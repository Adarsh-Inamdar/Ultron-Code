"""Tests for Stage 7 cognitive architecture, world model, and evolutionary search."""

from __future__ import annotations

import os
import time
from pathlib import Path

from click.testing import CliRunner

from ultron.cli import cli
from ultron.core.types import Trace
from ultron.learning.cognitive_research import (
    CognitiveCoordinator,
    EvolutionaryPromptSearch,
    StrategyGenome,
    WorldModelPredictor,
)
from ultron.learning.rsi_loop import RSIEngine
from ultron.traces.store import TraceStore


def _trace(query: str, agent: str, outcome: str, latency: float = 0.8) -> Trace:
    now = time.time()
    return Trace(
        query=query,
        agent=agent,
        model="fast-model",
        engine="jarvis_brain",
        result="ok" if outcome == "success" else "err",
        outcome=outcome,
        started_at=now,
        ended_at=now + latency,
        total_latency_seconds=latency,
    )


def test_world_model_fits_simulates_and_calibrates(tmp_path: Path) -> None:
    wm = WorldModelPredictor(home_dir=tmp_path)
    traces = [
        _trace("def add(a, b): return a + b", "orchestrator", "success", 0.5)
        for _ in range(8)
    ] + [
        _trace("def sub(a, b): return a - b", "simple", "failure", 2.0)
        for _ in range(5)
    ]

    ingested = wm.fit_from_traces(traces)
    assert ingested == 13
    assert (tmp_path / "world_model.json").exists()

    ranked = wm.simulate_rollout("def mul(a, b): return a * b", ["simple", "orchestrator"])
    assert ranked[0].strategy_key == "orchestrator"
    assert ranked[0].expected_success > ranked[1].expected_success

    err = wm.observe_outcome(
        "def div(a, b): return a / b",
        "orchestrator",
        predicted_success=0.9,
        actual_success=1.0,
        actual_latency=0.4,
    )
    assert 0.0 <= err <= 0.2
    assert abs(wm.mean_calibration_error - err) < 1e-4

    reloaded = WorldModelPredictor(home_dir=tmp_path)
    assert reloaded.predict("def x(): pass", "orchestrator").expected_success > 0.7


def test_evolutionary_search_keeps_pareto_elites(tmp_path: Path) -> None:
    evo = EvolutionaryPromptSearch(home_dir=tmp_path, max_population=4, seed=42)

    def fitness(genome: StrategyGenome) -> tuple[float, float, float]:
        # Favor orchestrator with turns around 8 and low temperature.
        acc = 0.85 if genome.agent_type == "orchestrator" else 0.55
        acc -= abs(genome.temperature - 0.2) * 0.2
        lat = 0.4 * genome.max_turns
        cost = 0.01 * genome.tool_budget
        return max(0.0, min(1.0, acc)), lat, cost

    for _ in range(3):
        survivors = evo.evolve_generation(fitness, offspring_count=4)

    assert len(survivors) <= 4
    assert (tmp_path / "evolution_population.json").exists()
    frontier = evo.pareto_frontier()
    assert len(frontier) >= 1
    assert any(g.agent_type == "orchestrator" for g in frontier)

    reloaded = EvolutionaryPromptSearch(home_dir=tmp_path, max_population=4)
    assert [g.genome_id for g in reloaded.population] == [g.genome_id for g in evo.population]


def test_cognitive_coordinator_switches_system1_and_system2(tmp_path: Path) -> None:
    wm = WorldModelPredictor(home_dir=tmp_path)
    wm.fit_from_traces([_trace("hi there", "simple", "success", 0.3) for _ in range(10)])
    coord = CognitiveCoordinator(world_model=wm)

    habit_plan = coord.plan("hello", candidates=["simple", "orchestrator"])
    assert habit_plan.mode == "system1"
    assert habit_plan.chosen_strategy == "simple"

    novel_plan = coord.plan(
        "calculate the integral of x^2 * exp(x) dx",
        candidates=["simple", "orchestrator"],
    )
    assert novel_plan.mode == "system2"


def test_rsi_engine_runs_stage7_and_cli_evolve(tmp_path: Path, monkeypatch) -> None:
    from ultron.core import config as core_config

    tmp_path.mkdir(parents=True, exist_ok=True)
    prev_home = os.environ.get("OPENJARVIS_HOME")
    os.environ["OPENJARVIS_HOME"] = str(tmp_path)
    try:
        store = TraceStore(tmp_path / "traces.db")
        for _ in range(4):
            store.save(_trace("short question", "orchestrator", "success", 0.4))

        engine = RSIEngine(
            trace_store=store,
            home_dir=tmp_path,
            enable_evolution=True,
            eval_fn=lambda: 0.9,
        )
        report = engine.run_cycle()
        assert report.accepted is True
        assert report.world_model_ingested == 4
        assert report.evolution_best_fitness is not None
        store.close()

        monkeypatch.setattr(
            core_config,
            "load_config",
            lambda: core_config.OpenJarvisConfig(
                traces=core_config.TracesConfig(db_path=str(tmp_path / "traces.db"))
            ),
        )
        res = CliRunner().invoke(cli, ["rsi", "evolve", "--generations", "2", "--population", "4"])
        assert res.exit_code == 0, res.output
        assert "Stage 7 Evolution" in res.output
        assert "Cognitive Plan:" in res.output
    finally:
        if prev_home is None:
            os.environ.pop("OPENJARVIS_HOME", None)
        else:
            os.environ["OPENJARVIS_HOME"] = prev_home
