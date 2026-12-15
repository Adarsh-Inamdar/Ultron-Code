"""Stage 7: Cognitive Architecture, World Model, and Evolutionary Search.

Implements three research primitives layered on top of Ultron's trace and
learning stack:
1. ``WorldModelPredictor`` — learns empirical ``(query_class, strategy)``
   outcome/latency transitions from ``TraceStore``, simulates candidate rollouts
   before acting, and tracks prediction calibration error.
2. ``EvolutionaryPromptSearch`` — maintains a Pareto-frontier population of
   agent strategy genomes (prompt directives, temperature, turn/tool budgets),
   evolving new generations via mutation, crossover, and fitness gating.
3. ``CognitiveCoordinator`` — dual-process (System 1 fast policy vs System 2
   deliberate rollout simulation) planner.
"""

from __future__ import annotations

import json
import math
import random
import uuid
from dataclasses import asdict, dataclass, field
from pathlib import Path
from typing import Any, Callable, Dict, List, Optional, Sequence

from ultron.learning.routing._utils import classify_query

_DEFAULT_DIRECTIVES = (
    "Answer concisely with verified tool outputs.",
    "Verify claims via web_search before answering time-sensitive questions.",
    "Break complex tasks into explicit verification steps before responding.",
    "Prefer direct local execution when offline, and cite sources when researching.",
)

_DEFAULT_AGENT_TYPES = ("simple", "orchestrator", "react")


@dataclass(slots=True)
class StrategyGenome:
    """Evolvable agent strategy / micro-architecture chromosome."""

    genome_id: str = field(default_factory=lambda: uuid.uuid4().hex[:10])
    agent_type: str = "orchestrator"
    temperature: float = 0.2
    max_turns: int = 8
    tool_budget: int = 5
    prompt_directive: str = _DEFAULT_DIRECTIVES[0]
    accuracy: float = 0.5
    latency: float = 1.0
    cost: float = 0.0
    generation: int = 0
    parent_id: Optional[str] = None

    @property
    def strategy_key(self) -> str:
        return f"{self.agent_type}:t{self.max_turns}"

    @property
    def scalar_fitness(self) -> float:
        """Single scalar summary balancing accuracy, latency, and cost."""
        latency_penalty = min(0.3, self.latency / 30.0)
        cost_penalty = min(0.2, self.cost * 2.0)
        return round(self.accuracy - latency_penalty - cost_penalty, 4)

    def dominates(self, other: "StrategyGenome") -> bool:
        """Pareto dominance: better-or-equal on all objectives, strictly better on >= 1."""
        not_worse = (
            self.accuracy >= other.accuracy
            and self.latency <= other.latency
            and self.cost <= other.cost
        )
        strictly_better = (
            self.accuracy > other.accuracy
            or self.latency < other.latency
            or self.cost < other.cost
        )
        return not_worse and strictly_better


@dataclass(slots=True)
class TransitionStats:
    """Empirical world-model statistics for ``(query_class, strategy_key)``."""

    sample_count: int = 0
    success_sum: float = 0.0
    latency_sum: float = 0.0
    steps_sum: float = 0.0

    @property
    def success_prob(self) -> float:
        # Laplace-smoothed probability in [0, 1]
        return (self.success_sum + 1.0) / (self.sample_count + 2.0)

    @property
    def avg_latency(self) -> float:
        return self.latency_sum / self.sample_count if self.sample_count > 0 else 2.0

    @property
    def avg_steps(self) -> float:
        return self.steps_sum / self.sample_count if self.sample_count > 0 else 1.0

    @property
    def uncertainty(self) -> float:
        return 1.0 / math.sqrt(self.sample_count + 1.0)


@dataclass(slots=True)
class RolloutPrediction:
    """Predicted outcome of running a candidate strategy on a query."""

    strategy_key: str
    query_class: str
    expected_success: float
    expected_latency: float
    expected_steps: float
    uncertainty: float
    ucb_score: float
    genome: Optional[StrategyGenome] = None


@dataclass(slots=True)
class CognitivePlan:
    """Dual-process decision output from ``CognitiveCoordinator``."""

    mode: str  # "system1" | "system2"
    query_class: str
    chosen_strategy: str
    prediction: RolloutPrediction
    alternatives: List[RolloutPrediction] = field(default_factory=list)


class WorldModelPredictor:
    """Empirical state-transition predictor and rollout simulator."""

    def __init__(self, *, home_dir: str | Path | None = None) -> None:
        self._home_dir = Path(home_dir) if home_dir is not None else None
        self._transitions: Dict[str, TransitionStats] = {}
        self._calibration_errors: List[float] = []
        if self._home_dir is not None:
            self._home_dir.mkdir(parents=True, exist_ok=True)
            self._load()

    def _key(self, query_class: str, strategy_key: str) -> str:
        return f"{query_class}::{strategy_key}"

    def fit_from_traces(self, traces: Sequence[Any]) -> int:
        """Update transition counts from historical traces. Returns traces ingested."""
        ingested = 0
        for trace in traces:
            query = getattr(trace, "query", "") or ""
            agent = getattr(trace, "agent", "") or "orchestrator"
            model = getattr(trace, "model", "") or "default"
            steps = list(getattr(trace, "steps", []) or [])
            outcome_raw = str(getattr(trace, "outcome", "") or "").lower()
            if outcome_raw == "success":
                success = 1.0
            elif outcome_raw == "failure":
                success = 0.0
            else:
                fb = getattr(trace, "feedback", None)
                if fb is None:
                    continue
                success = max(0.0, min(1.0, float(fb)))

            latency = float(getattr(trace, "total_latency_seconds", 0.0) or 0.0)
            qclass = classify_query(query)
            for key in (agent, model, f"{agent}:{model}"):
                stat = self._transitions.setdefault(self._key(qclass, key), TransitionStats())
                stat.sample_count += 1
                stat.success_sum += success
                stat.latency_sum += max(0.0, latency)
                stat.steps_sum += float(len(steps) or 1)
            ingested += 1
        self._save()
        return ingested

    def predict(
        self,
        query: str,
        strategy_key: str,
        *,
        exploration_c: float = 0.35,
        genome: Optional[StrategyGenome] = None,
    ) -> RolloutPrediction:
        """Predict success, latency, uncertainty, and UCB utility for ``strategy_key``."""
        qclass = classify_query(query)
        stat = self._transitions.get(self._key(qclass, strategy_key))
        if stat is None and genome is not None:
            stat = self._transitions.get(self._key(qclass, genome.agent_type))
        if stat is None:
            stat = TransitionStats()

        prior_success = stat.success_prob
        if genome is not None and stat.sample_count == 0:
            prior_success = max(0.0, min(1.0, genome.accuracy))
        latency_penalty = min(0.25, stat.avg_latency / 40.0)
        ucb = prior_success - latency_penalty + exploration_c * stat.uncertainty
        return RolloutPrediction(
            strategy_key=strategy_key,
            query_class=qclass,
            expected_success=round(prior_success, 4),
            expected_latency=round(stat.avg_latency, 4),
            expected_steps=round(stat.avg_steps, 4),
            uncertainty=round(stat.uncertainty, 4),
            ucb_score=round(ucb, 4),
            genome=genome,
        )

    def simulate_rollout(
        self,
        query: str,
        candidates: Sequence[str | StrategyGenome],
        *,
        exploration_c: float = 0.35,
    ) -> List[RolloutPrediction]:
        """Rank candidate strategies or genomes using predicted rollouts."""
        preds: List[RolloutPrediction] = []
        for cand in candidates:
            if isinstance(cand, StrategyGenome):
                preds.append(
                    self.predict(
                        query,
                        cand.strategy_key,
                        exploration_c=exploration_c,
                        genome=cand,
                    )
                )
            else:
                preds.append(
                    self.predict(query, str(cand), exploration_c=exploration_c)
                )
        preds.sort(key=lambda p: p.ucb_score, reverse=True)
        return preds

    def observe_outcome(
        self,
        query: str,
        strategy_key: str,
        predicted_success: float,
        actual_success: float,
        actual_latency: float = 0.0,
        steps_taken: int = 1,
    ) -> float:
        """Record observed outcome, update transition stats, and return MAE error."""
        err = abs(predicted_success - actual_success)
        self._calibration_errors.append(round(err, 4))
        self._calibration_errors = self._calibration_errors[-200:]

        qclass = classify_query(query)
        stat = self._transitions.setdefault(self._key(qclass, strategy_key), TransitionStats())
        stat.sample_count += 1
        stat.success_sum += max(0.0, min(1.0, actual_success))
        stat.latency_sum += max(0.0, actual_latency)
        stat.steps_sum += float(max(1, steps_taken))
        self._save()
        return err

    @property
    def mean_calibration_error(self) -> float:
        if not self._calibration_errors:
            return 0.0
        return round(sum(self._calibration_errors) / len(self._calibration_errors), 4)

    def _save(self) -> None:
        if self._home_dir is None:
            return
        path = self._home_dir / "world_model.json"
        payload = {
            "transitions": {k: asdict(v) for k, v in self._transitions.items()},
            "calibration_errors": self._calibration_errors,
        }
        path.write_text(json.dumps(payload, indent=2), encoding="utf-8")

    def _load(self) -> None:
        if self._home_dir is None:
            return
        path = self._home_dir / "world_model.json"
        if not path.exists():
            return
        try:
            data = json.loads(path.read_text(encoding="utf-8"))
            for k, raw in (data.get("transitions") or {}).items():
                self._transitions[k] = TransitionStats(
                    sample_count=int(raw.get("sample_count", 0)),
                    success_sum=float(raw.get("success_sum", 0.0)),
                    latency_sum=float(raw.get("latency_sum", 0.0)),
                    steps_sum=float(raw.get("steps_sum", 0.0)),
                )
            self._calibration_errors = [
                float(x) for x in (data.get("calibration_errors") or [])
            ]
        except (OSError, ValueError, TypeError):
            self._transitions = {}


class EvolutionaryPromptSearch:
    """Pareto-frontier evolutionary search over agent strategy genomes."""

    def __init__(
        self,
        *,
        home_dir: str | Path | None = None,
        max_population: int = 6,
        seed: int | None = None,
        mutator_fn: Optional[Callable[[StrategyGenome, random.Random], StrategyGenome]] = None,
    ) -> None:
        self._home_dir = Path(home_dir) if home_dir is not None else None
        self._max_population = max(2, max_population)
        self._rng = random.Random(seed)
        self._mutator_fn = mutator_fn
        self._population: List[StrategyGenome] = []
        if self._home_dir is not None:
            self._home_dir.mkdir(parents=True, exist_ok=True)
            self._load()
        if not self._population:
            self._population = [
                StrategyGenome(
                    agent_type=agent,
                    temperature=0.15 if agent == "orchestrator" else 0.3,
                    max_turns=8 if agent != "simple" else 1,
                    prompt_directive=directive,
                )
                for agent, directive in zip(_DEFAULT_AGENT_TYPES, _DEFAULT_DIRECTIVES)
            ]
            self._save()

    @property
    def population(self) -> List[StrategyGenome]:
        return list(self._population)

    def pareto_frontier(
        self, genomes: Sequence[StrategyGenome] | None = None
    ) -> List[StrategyGenome]:
        """Return non-dominated genomes across accuracy, latency, and cost."""
        pool = list(genomes if genomes is not None else self._population)
        frontier: List[StrategyGenome] = []
        for g in pool:
            if not any(other is not g and other.dominates(g) for other in pool):
                frontier.append(g)
        frontier.sort(key=lambda x: x.scalar_fitness, reverse=True)
        return frontier

    def mutate(self, parent: StrategyGenome, generation: int) -> StrategyGenome:
        """Create a mutated child genome from *parent*."""
        if self._mutator_fn is not None:
            child = self._mutator_fn(parent, self._rng)
            child.generation = generation
            child.parent_id = parent.genome_id
            return child

        temp_delta = self._rng.choice([-0.1, 0.0, 0.1])
        turn_delta = self._rng.choice([-2, 0, 2])
        budget_delta = self._rng.choice([-1, 0, 1])
        agent_type = (
            self._rng.choice(_DEFAULT_AGENT_TYPES)
            if self._rng.random() < 0.25
            else parent.agent_type
        )
        directive = (
            self._rng.choice(_DEFAULT_DIRECTIVES)
            if self._rng.random() < 0.4
            else parent.prompt_directive
        )
        return StrategyGenome(
            agent_type=agent_type,
            temperature=round(max(0.0, min(1.0, parent.temperature + temp_delta)), 2),
            max_turns=max(1, min(20, parent.max_turns + turn_delta)),
            tool_budget=max(1, min(12, parent.tool_budget + budget_delta)),
            prompt_directive=directive,
            generation=generation,
            parent_id=parent.genome_id,
        )

    def evolve_generation(
        self,
        fitness_fn: Callable[[StrategyGenome], tuple[float, float, float]],
        *,
        offspring_count: int = 4,
    ) -> List[StrategyGenome]:
        """Evaluate parents + mutated offspring and retain Pareto elites.

        ``fitness_fn(genome)`` must return ``(accuracy, latency, cost)``.
        """
        next_gen = max((g.generation for g in self._population), default=0) + 1
        candidates = list(self._population)
        for _ in range(offspring_count):
            parent = self._rng.choice(self._population)
            candidates.append(self.mutate(parent, next_gen))

        for g in candidates:
            acc, lat, cost = fitness_fn(g)
            g.accuracy = float(acc)
            g.latency = float(lat)
            g.cost = float(cost)

        frontier = self.pareto_frontier(candidates)
        frontier_ids = {g.genome_id for g in frontier}
        rest = sorted(
            (g for g in candidates if g.genome_id not in frontier_ids),
            key=lambda x: x.scalar_fitness,
            reverse=True,
        )
        survivors = (frontier + rest)[: self._max_population]
        survivors.sort(key=lambda x: x.scalar_fitness, reverse=True)
        self._population = survivors
        self._save()
        return list(self._population)

    def _save(self) -> None:
        if self._home_dir is None:
            return
        path = self._home_dir / "evolution_population.json"
        path.write_text(
            json.dumps([asdict(g) for g in self._population], indent=2),
            encoding="utf-8",
        )

    def _load(self) -> None:
        if self._home_dir is None:
            return
        path = self._home_dir / "evolution_population.json"
        if not path.exists():
            return
        try:
            raw_list = json.loads(path.read_text(encoding="utf-8"))
            if isinstance(raw_list, list):
                self._population = [StrategyGenome(**item) for item in raw_list]
        except (OSError, ValueError, TypeError):
            self._population = []


class CognitiveCoordinator:
    """Dual-process planner combining fast System-1 routing and System-2 rollouts."""

    def __init__(
        self,
        *,
        world_model: WorldModelPredictor,
        evolution: EvolutionaryPromptSearch | None = None,
        system1_uncertainty_threshold: float = 0.40,
        system1_min_success: float = 0.70,
    ) -> None:
        self._world_model = world_model
        self._evolution = evolution
        self._uncertainty_threshold = system1_uncertainty_threshold
        self._min_success = system1_min_success

    def plan(
        self,
        query: str,
        candidates: Sequence[str | StrategyGenome] | None = None,
    ) -> CognitivePlan:
        """Choose System 1 (confident habit) or System 2 (rollout deliberation)."""
        pool: Sequence[str | StrategyGenome] = (
            candidates
            if candidates is not None
            else (self._evolution.population if self._evolution is not None else _DEFAULT_AGENT_TYPES)
        )
        ranked = self._world_model.simulate_rollout(query, pool)
        top = ranked[0]
        is_confident = (
            top.uncertainty <= self._uncertainty_threshold
            and top.expected_success >= self._min_success
        )
        mode = "system1" if is_confident else "system2"
        return CognitivePlan(
            mode=mode,
            query_class=top.query_class,
            chosen_strategy=top.strategy_key,
            prediction=top,
            alternatives=ranked[1:],
        )


__all__ = [
    "CognitiveCoordinator",
    "CognitivePlan",
    "EvolutionaryPromptSearch",
    "RolloutPrediction",
    "StrategyGenome",
    "TransitionStats",
    "WorldModelPredictor",
]
