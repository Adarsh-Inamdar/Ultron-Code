"""Closed-loop Recursive Self-Improvement (RSI) orchestrator for Ultron.

Connects Stages 1-6 into one repeatable, gated cycle:
1. Knowledge acquisition (optional web search -> memory + TraceStore)
2. Continuous learning (LearnedRouterPolicy updates, trace mining, optional GRPO)
3. Self-improvement (SkillDiscovery -> persistent skill manifests, LearningOrchestrator,
   optional SpecSearchOrchestrator)
4. Controlled evolution (before/after evaluation gate + checkpoint rollback/retention)
"""

from __future__ import annotations

import json
import logging
import shutil
import time
from dataclasses import asdict, dataclass, field
from pathlib import Path
from typing import Any, Callable, Dict, List, Optional, Sequence

from ultron.core.types import StepType, Trace, TraceStep
from ultron.learning.agents.skill_discovery import SkillDiscovery
from ultron.learning.cognitive_research import (
    CognitiveCoordinator,
    EvolutionaryPromptSearch,
    WorldModelPredictor,
)
from ultron.learning.learning_orchestrator import LearningOrchestrator
from ultron.learning.routing.learned_router import LearnedRouterPolicy
from ultron.traces.analyzer import TraceAnalyzer

logger = logging.getLogger(__name__)


def default_trace_eval(trace_store: Any, *, limit: int = 200) -> float:
    """Compute a [0, 1] composite self-evaluation score from recent traces.

    Combines success rate (70%) and explicit feedback / latency efficiency (30%)
    when no external held-out benchmark is supplied.
    """
    traces = trace_store.list_traces(limit=limit)
    if not traces:
        return 0.0
    total = len(traces)
    successes = 0
    feedback_scores: List[float] = []
    for trace in traces:
        outcome = str(getattr(trace, "outcome", "") or "").lower()
        if outcome == "success":
            successes += 1
        fb = getattr(trace, "feedback", None)
        if fb is not None:
            feedback_scores.append(max(0.0, min(1.0, float(fb))))
    success_rate = successes / total
    avg_feedback = (
        sum(feedback_scores) / len(feedback_scores) if feedback_scores else success_rate
    )
    return round(0.7 * success_rate + 0.3 * avg_feedback, 4)


@dataclass(slots=True)
class RSICycleReport:
    """Structured summary of one recursive self-improvement cycle."""

    timestamp: float
    acquired_topics: int = 0
    traces_analyzed: int = 0
    discovered_skills: List[str] = field(default_factory=list)
    router_updated: bool = False
    router_changes: Dict[str, Dict[str, str]] = field(default_factory=dict)
    learning_status: str = "skipped"
    grpo_status: str = "skipped"
    spec_search_status: str = "skipped"
    world_model_ingested: int = 0
    evolution_best_fitness: Optional[float] = None
    eval_before: Optional[float] = None
    eval_after: Optional[float] = None
    accepted: bool = False
    rolled_back: bool = False
    error: Optional[str] = None

    def to_dict(self) -> Dict[str, Any]:
        """Return a JSON-serializable dict representation."""
        return asdict(self)


class RSIEngine:
    """Coordinate a full acquire -> learn -> improve -> validate -> retain cycle."""

    def __init__(
        self,
        *,
        trace_store: Any,
        home_dir: str | Path,
        memory_backend: Any | None = None,
        search_fn: Optional[Callable[[str], str]] = None,
        eval_fn: Optional[Callable[[], float]] = None,
        spec_search_orchestrator: Any | None = None,
        checkpoint_store: Any | None = None,
        min_improvement: float = 0.0,
        max_regression: float = 0.01,
        skill_min_frequency: int = 2,
        enable_grpo: bool = False,
        grpo_reward_fn: Any | None = None,
        enable_evolution: bool = False,
        available_models: Optional[List[str]] = None,
        default_model: str = "",
    ) -> None:
        self._trace_store = trace_store
        self._home_dir = Path(home_dir)
        self._home_dir.mkdir(parents=True, exist_ok=True)
        self._agents_dir = self._home_dir / "agents"
        self._agents_dir.mkdir(parents=True, exist_ok=True)
        self._memory_backend = memory_backend
        self._search_fn = search_fn
        self._eval_fn = eval_fn
        self._spec_search = spec_search_orchestrator
        self._checkpoint_store = checkpoint_store
        self._min_improvement = min_improvement
        self._max_regression = max_regression
        self._enable_grpo = enable_grpo
        self._grpo_reward_fn = grpo_reward_fn
        self._enable_evolution = enable_evolution

        self._analyzer = TraceAnalyzer(trace_store)
        self._router_policy = LearnedRouterPolicy(
            analyzer=self._analyzer,
            available_models=available_models or [],
            default_model=default_model,
        )
        self._load_router_policy()
        self._skill_discovery = SkillDiscovery(min_frequency=skill_min_frequency)
        self._world_model = WorldModelPredictor(home_dir=self._home_dir)
        self._evolution = EvolutionaryPromptSearch(home_dir=self._home_dir)
        self._coordinator = CognitiveCoordinator(
            world_model=self._world_model,
            evolution=self._evolution,
        )
        self._learning_orch = LearningOrchestrator(
            trace_store=trace_store,
            config_dir=self._agents_dir,
            eval_fn=None,  # Gating is handled holistically across the full RSI cycle.
            min_improvement=min_improvement,
        )

    @property
    def router_policy(self) -> LearnedRouterPolicy:
        """Return the continuously updated router policy."""
        return self._router_policy

    @property
    def world_model(self) -> WorldModelPredictor:
        """Return the Stage 7 empirical world model."""
        return self._world_model

    @property
    def coordinator(self) -> CognitiveCoordinator:
        """Return the Stage 7 dual-process cognitive coordinator."""
        return self._coordinator

    def acquire_knowledge(self, topics: Sequence[str]) -> int:
        """Research *topics* via ``search_fn``, store in memory, and log traces."""
        if not topics:
            return 0
        search = self._search_fn or self._default_web_search
        acquired = 0
        for topic in topics:
            clean_topic = topic.strip()
            if not clean_topic:
                continue
            started = time.time()
            try:
                summary = (search(clean_topic) or "").strip()
                ended = time.time()
                if not summary:
                    continue
                if self._memory_backend is not None and hasattr(self._memory_backend, "store"):
                    self._memory_backend.store(
                        f"[{clean_topic}] {summary}",
                        metadata={"source": "rsi_web_research", "topic": clean_topic},
                    )
                trace = Trace(
                    query=f"research: {clean_topic}",
                    agent="rsi_researcher",
                    model="web_search",
                    engine="rsi",
                    result=summary[:2000],
                    outcome="success",
                    started_at=started,
                    ended_at=ended,
                    total_latency_seconds=max(0.0, ended - started),
                    metadata={"topic": clean_topic, "rsi_stage": "acquire"},
                )
                trace.add_step(
                    TraceStep(
                        step_type=StepType.TOOL_CALL,
                        timestamp=started,
                        duration_seconds=max(0.0, ended - started),
                        input={"tool": "web_search", "query": clean_topic},
                        output={"result": summary[:500]},
                    )
                )
                self._trace_store.save(trace)
                acquired += 1
            except Exception as exc:
                logger.warning("Knowledge acquisition failed for %r: %s", clean_topic, exc)
        return acquired

    def run_cycle(
        self,
        *,
        topics: Sequence[str] = (),
        agent_id: str | None = None,
        trace_limit: int = 500,
    ) -> RSICycleReport:
        """Execute one full gated RSI cycle."""
        report = RSICycleReport(timestamp=time.time())
        backup_dir = self._snapshot_state()
        prev_policy_map = dict(self._router_policy._policy_map)
        prev_confidence = dict(self._router_policy._confidence)
        stage_handle = self._begin_checkpoint(f"rsi-{int(report.timestamp)}")

        try:
            # Stage 1-3: Acquire knowledge from external sources if topics were given.
            if topics:
                report.acquired_topics = self.acquire_knowledge(topics)

            # Stage 3b / 5: Baseline self-evaluation before applying adaptations.
            if self._eval_fn is not None:
                report.eval_before = float(self._eval_fn())

            traces = self._trace_store.list_traces(limit=trace_limit)
            report.traces_analyzed = len(traces)

            # Stage 7a: Update empirical world model transitions from traces.
            if traces:
                report.world_model_ingested = self._world_model.fit_from_traces(traces)

            # Stage 4a: Update contextual routing policy from observed traces.
            router_res = self._router_policy.update_from_traces()
            report.router_updated = bool(router_res.get("updated", False))
            report.router_changes = dict(router_res.get("changes", {}))
            if report.router_updated:
                self._save_router_policy()

            # Stage 5a: Mine recurring tool patterns into reusable skill manifests.
            discovered = self._skill_discovery.analyze_traces(traces)
            if discovered:
                self._persist_discovered_skills(self._skill_discovery.to_skill_manifests())
                report.discovered_skills = [s.name for s in discovered]

            # Stage 5b: Run trace mining + agent config evolution.
            learn_res = self._learning_orch.run(agent_id=agent_id)
            report.learning_status = str(learn_res.get("status", "unknown"))

            # Stage 4b: Optional RL fine-tuning (GRPO) when explicitly enabled.
            if self._enable_grpo:
                report.grpo_status = self._maybe_run_grpo()

            # Stage 7b: Optional evolutionary strategy search over world model.
            if self._enable_evolution:
                survivors = self._evolution.evolve_generation(
                    lambda g: (
                        self._world_model.predict(
                            "general task", g.strategy_key, exploration_c=0.0, genome=g
                        ).expected_success,
                        self._world_model.predict(
                            "general task", g.strategy_key, exploration_c=0.0, genome=g
                        ).expected_latency,
                        float(g.tool_budget) * 0.001,
                    )
                )
                if survivors:
                    report.evolution_best_fitness = survivors[0].scalar_fitness

            # Stage 6a: Optional spec-search architecture optimization.
            if self._spec_search is not None:
                from ultron.learning.spec_search.triggers import OnDemandTrigger

                session = self._spec_search.run(OnDemandTrigger())
                report.spec_search_status = str(
                    getattr(getattr(session, "status", None), "value", getattr(session, "status", "unknown"))
                )

            # Stage 6b: Post-adaptation evaluation + regression gate.
            if self._eval_fn is not None:
                report.eval_after = float(self._eval_fn())
                baseline = report.eval_before if report.eval_before is not None else 0.0
                delta = report.eval_after - baseline
                if delta < -self._max_regression or (
                    self._min_improvement > 0 and delta < self._min_improvement
                ):
                    self._restore_snapshot(backup_dir)
                    self._router_policy._policy_map = prev_policy_map
                    self._router_policy._confidence = prev_confidence
                    self._discard_checkpoint(stage_handle)
                    report.accepted = False
                    report.rolled_back = True
                else:
                    report.accepted = True
                    self._commit_checkpoint(report, stage_handle)
            else:
                report.accepted = bool(
                    report.router_updated
                    or report.discovered_skills
                    or report.learning_status == "completed"
                    or report.acquired_topics > 0
                )
                if report.accepted:
                    self._commit_checkpoint(report, stage_handle)
                else:
                    self._discard_checkpoint(stage_handle)
        except Exception as exc:
            logger.warning("RSI cycle failed; restoring pre-cycle state: %s", exc)
            self._restore_snapshot(backup_dir)
            self._router_policy._policy_map = prev_policy_map
            self._router_policy._confidence = prev_confidence
            self._discard_checkpoint(stage_handle)
            report.accepted = False
            report.rolled_back = True
            report.error = str(exc)
        finally:
            shutil.rmtree(backup_dir, ignore_errors=True)
            self._append_history(report)

        return report

    def _maybe_run_grpo(self) -> str:
        try:
            from ultron.core.config import GRPOConfig
            from ultron.learning.intelligence.grpo_trainer import GRPOTrainer

            trainer = GRPOTrainer(GRPOConfig(), reward_fn=self._grpo_reward_fn)
            res = trainer.train(self._trace_store)
            return str(res.get("status", "unknown"))
        except Exception as exc:
            logger.debug("GRPO step skipped: %s", exc)
            return f"error: {exc}"

    def _default_web_search(self, query: str) -> str:
        from ultron.tools.web_search import WebSearchTool

        res = WebSearchTool().execute(query=query, max_results=5)
        if not getattr(res, "success", False):
            return ""
        return str(getattr(res, "content", "") or getattr(res, "output", "") or "")

    def _persist_discovered_skills(self, manifests: List[Dict[str, Any]]) -> None:
        skills_path = self._home_dir / "discovered_skills.json"
        existing: Dict[str, Dict[str, Any]] = {}
        if skills_path.exists():
            try:
                loaded = json.loads(skills_path.read_text(encoding="utf-8"))
                if isinstance(loaded, list):
                    existing = {item["name"]: item for item in loaded if "name" in item}
            except (OSError, ValueError, TypeError):
                existing = {}
        for manifest in manifests:
            name = manifest.get("name")
            if name:
                existing[name] = manifest
        skills_path.write_text(
            json.dumps(list(existing.values()), indent=2),
            encoding="utf-8",
        )

    def _snapshot_state(self) -> Path:
        snap = self._home_dir / f".rsi_backup_{int(time.time() * 1000)}"
        snap.mkdir(parents=True, exist_ok=True)
        if self._agents_dir.exists():
            shutil.copytree(self._agents_dir, snap / "agents", dirs_exist_ok=True)
        for fname in (
            "discovered_skills.json",
            "router_policy.json",
            "world_model.json",
            "evolution_population.json",
        ):
            src = self._home_dir / fname
            if src.exists():
                shutil.copy2(src, snap / fname)
        return snap

    def _restore_snapshot(self, backup_dir: Path) -> None:
        if not backup_dir.exists():
            return
        agents_backup = backup_dir / "agents"
        if agents_backup.exists():
            shutil.rmtree(self._agents_dir, ignore_errors=True)
            shutil.copytree(agents_backup, self._agents_dir, dirs_exist_ok=True)
        for fname in (
            "discovered_skills.json",
            "router_policy.json",
            "world_model.json",
            "evolution_population.json",
        ):
            target = self._home_dir / fname
            backup = backup_dir / fname
            if backup.exists():
                shutil.copy2(backup, target)
            elif target.exists():
                target.unlink()
        self._world_model = WorldModelPredictor(home_dir=self._home_dir)
        self._evolution = EvolutionaryPromptSearch(home_dir=self._home_dir)
        self._coordinator = CognitiveCoordinator(
            world_model=self._world_model,
            evolution=self._evolution,
        )

    def _load_router_policy(self) -> None:
        router_file = self._home_dir / "router_policy.json"
        if not router_file.exists():
            return
        try:
            data = json.loads(router_file.read_text(encoding="utf-8"))
            if isinstance(data, dict):
                pmap = data.get("policy_map")
                conf = data.get("confidence")
                if isinstance(pmap, dict):
                    self._router_policy._policy_map = {
                        str(k): str(v) for k, v in pmap.items()
                    }
                if isinstance(conf, dict):
                    self._router_policy._confidence = {
                        str(k): int(v) for k, v in conf.items()
                    }
        except (OSError, ValueError, TypeError):
            logger.debug("Ignoring malformed router_policy.json", exc_info=True)

    def _save_router_policy(self) -> None:
        router_file = self._home_dir / "router_policy.json"
        router_file.write_text(
            json.dumps(
                {
                    "policy_map": dict(self._router_policy._policy_map),
                    "confidence": dict(self._router_policy._confidence),
                },
                indent=2,
            ),
            encoding="utf-8",
        )

    def _begin_checkpoint(self, edit_id: str) -> Any:
        if self._checkpoint_store is None:
            return None
        try:
            if hasattr(self._checkpoint_store, "init_repo"):
                self._checkpoint_store.init_repo()
            if hasattr(self._checkpoint_store, "begin_stage"):
                return self._checkpoint_store.begin_stage(edit_id)
        except Exception as exc:
            logger.debug("Checkpoint begin skipped: %s", exc)
        return None

    def _discard_checkpoint(self, stage_handle: Any) -> None:
        if self._checkpoint_store is None or stage_handle is None:
            return
        try:
            if hasattr(self._checkpoint_store, "discard_stage"):
                self._checkpoint_store.discard_stage(stage_handle)
        except Exception as exc:
            logger.debug("Checkpoint discard failed: %s", exc)

    def _commit_checkpoint(self, report: RSICycleReport, stage_handle: Any = None) -> None:
        if self._checkpoint_store is None:
            return
        if hasattr(self._checkpoint_store, "commit_validated"):
            self._checkpoint_store.commit_validated(report.to_dict())
            return
        if stage_handle is not None and hasattr(self._checkpoint_store, "commit_stage"):
            try:
                if getattr(self._checkpoint_store, "_working_tree_dirty", lambda: True)():
                    self._checkpoint_store.commit_stage(
                        stage_handle,
                        message=f"rsi: validated cycle (skills={len(report.discovered_skills)})",
                        session_id=f"rsi-{int(report.timestamp)}",
                        risk_tier="auto",
                    )
            except Exception as exc:
                logger.debug("Checkpoint commit skipped: %s", exc)

    def _append_history(self, report: RSICycleReport) -> None:
        history_path = self._home_dir / "rsi_history.jsonl"
        with open(history_path, "a", encoding="utf-8") as fh:
            fh.write(json.dumps(report.to_dict()) + "\n")


__all__ = ["RSICycleReport", "RSIEngine", "default_trace_eval"]
