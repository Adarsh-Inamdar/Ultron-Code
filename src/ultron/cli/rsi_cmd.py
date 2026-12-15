"""``jarvis rsi`` — Recursive Self-Improvement (RSI) CLI commands."""

from __future__ import annotations

import json
import time
from pathlib import Path
from typing import Any, Optional, Tuple

import click
from rich.console import Console
from rich.table import Table

from ultron.core.config import load_config
from ultron.core.paths import get_config_dir


def _build_engine(
    *,
    enable_grpo: bool = False,
    enable_evolution: bool = False,
    use_eval: bool = True,
    min_improvement: float = 0.0,
    max_regression: float = 0.01,
    home_dir: Optional[Path] = None,
) -> Tuple[Any, Any]:
    """Instantiate TraceStore, optional MemoryBackend/CheckpointStore, and RSIEngine."""
    from ultron.learning.rsi_loop import RSIEngine, default_trace_eval
    from ultron.traces.store import TraceStore

    cfg = load_config()
    resolved_home = Path(home_dir) if home_dir is not None else get_config_dir()
    trace_store = TraceStore(cfg.traces.db_path)

    memory_backend = None
    try:
        from ultron.core.registry import MemoryRegistry
        from ultron.tools import storage

        storage.ensure_backends()
        mem_key = cfg.memory.default_backend
        if MemoryRegistry.contains(mem_key):
            memory_backend = MemoryRegistry.create(mem_key, db_path=cfg.memory.db_path)
    except Exception:
        memory_backend = None

    checkpoint_store = None
    try:
        from ultron.learning.spec_search.checkpoint.store import CheckpointStore

        checkpoint_store = CheckpointStore(resolved_home)
    except Exception:
        checkpoint_store = None

    eval_fn = (lambda: default_trace_eval(trace_store)) if use_eval else None
    engine = RSIEngine(
        trace_store=trace_store,
        home_dir=resolved_home,
        memory_backend=memory_backend,
        eval_fn=eval_fn,
        checkpoint_store=checkpoint_store,
        min_improvement=min_improvement,
        max_regression=max_regression,
        enable_grpo=enable_grpo,
        enable_evolution=enable_evolution,
    )
    return engine, trace_store


def _render_report(console: Console, report: Any) -> None:
    table = Table(title="Ultron RSI Cycle")
    table.add_column("Metric", style="cyan")
    table.add_column("Value")
    table.add_row("Acquired topics", str(report.acquired_topics))
    table.add_row("Traces analyzed", str(report.traces_analyzed))
    table.add_row(
        "Discovered skills",
        ", ".join(report.discovered_skills) if report.discovered_skills else "none",
    )
    table.add_row("Router updated", str(report.router_updated))
    table.add_row("Learning status", report.learning_status)
    table.add_row("GRPO status", report.grpo_status)
    table.add_row("World model traces", str(report.world_model_ingested))
    if report.evolution_best_fitness is not None:
        table.add_row("Evolution best fitness", str(report.evolution_best_fitness))
    table.add_row(
        "Eval (before -> after)",
        f"{report.eval_before} -> {report.eval_after}",
    )
    table.add_row("Accepted", "[green]yes[/green]" if report.accepted else "[yellow]no[/yellow]")
    table.add_row("Rolled back", "[red]yes[/red]" if report.rolled_back else "no")
    if report.error:
        table.add_row("Error", report.error)
    console.print(table)


@click.group("rsi")
def rsi_group() -> None:
    """Run and inspect Ultron's recursive self-improvement loop."""


@rsi_group.command("run")
@click.option(
    "-t",
    "--topic",
    "topics",
    multiple=True,
    help="Research topic to acquire from the web before learning (repeatable).",
)
@click.option("--grpo", is_flag=True, help="Run GRPO policy optimization if torch is installed.")
@click.option("--evolve", is_flag=True, help="Run Stage 7 evolutionary strategy search.")
@click.option("--no-eval", is_flag=True, help="Skip before/after trace evaluation gating.")
@click.option("--min-improvement", type=float, default=0.0, show_default=True)
@click.option("--max-regression", type=float, default=0.01, show_default=True)
@click.option("--json", "as_json", is_flag=True, help="Print JSON summary.")
def rsi_run(
    topics: tuple[str, ...],
    grpo: bool,
    evolve: bool,
    no_eval: bool,
    min_improvement: float,
    max_regression: float,
    as_json: bool,
) -> None:
    """Execute one gated recursive self-improvement cycle."""
    console = Console()
    engine, trace_store = _build_engine(
        enable_grpo=grpo,
        enable_evolution=evolve,
        use_eval=not no_eval,
        min_improvement=min_improvement,
        max_regression=max_regression,
    )
    try:
        report = engine.run_cycle(topics=list(topics))
    finally:
        trace_store.close()

    if as_json:
        click.echo(json.dumps(report.to_dict(), indent=2))
        return
    _render_report(console, report)


@rsi_group.command("loop")
@click.option(
    "-t",
    "--topic",
    "topics",
    multiple=True,
    help="Research topic to query each cycle (repeatable).",
)
@click.option(
    "--interval",
    type=click.IntRange(1, 86400 * 7),
    default=3600,
    show_default=True,
    help="Seconds to wait between cycles.",
)
@click.option(
    "--max-cycles",
    type=click.IntRange(0, 100000),
    default=0,
    show_default=True,
    help="Stop after N cycles (0 = run until Ctrl-C).",
)
@click.option("--grpo", is_flag=True, help="Run GRPO when torch is installed.")
def rsi_loop(
    topics: tuple[str, ...],
    interval: int,
    max_cycles: int,
    grpo: bool,
) -> None:
    """Continuously run autonomous RSI cycles on an interval."""
    console = Console()
    engine, trace_store = _build_engine(enable_grpo=grpo)
    cycle = 0
    try:
        while max_cycles == 0 or cycle < max_cycles:
            cycle += 1
            console.print(f"[cyan]Starting RSI cycle #{cycle}...[/cyan]")
            report = engine.run_cycle(topics=list(topics))
            _render_report(console, report)
            if max_cycles != 0 and cycle >= max_cycles:
                break
            time.sleep(interval)
    except KeyboardInterrupt:
        console.print("[yellow]RSI loop stopped.[/yellow]")
    finally:
        trace_store.close()


@rsi_group.command("status")
@click.option("--limit", type=int, default=10, show_default=True, help="Recent cycles to show.")
def rsi_status(limit: int) -> None:
    """Show RSI cycle history, discovered skills, and learned router mappings."""
    console = Console()
    home_dir = get_config_dir()

    history_path = home_dir / "rsi_history.jsonl"
    if history_path.exists():
        lines = [ln for ln in history_path.read_text(encoding="utf-8").splitlines() if ln.strip()]
        recent = [json.loads(ln) for ln in lines[-limit:]]
        table = Table(title=f"Recent RSI Cycles (showing {len(recent)} of {len(lines)})")
        table.add_column("Traces", justify="right")
        table.add_column("Topics", justify="right")
        table.add_column("Skills", justify="right")
        table.add_column("Eval")
        table.add_column("Accepted")
        table.add_column("Rolled Back")
        for row in recent:
            table.add_row(
                str(row.get("traces_analyzed", 0)),
                str(row.get("acquired_topics", 0)),
                str(len(row.get("discovered_skills", []))),
                f"{row.get('eval_before')} -> {row.get('eval_after')}",
                str(row.get("accepted", False)),
                str(row.get("rolled_back", False)),
            )
        console.print(table)
    else:
        console.print("[yellow]No RSI cycles recorded yet. Run 'jarvis rsi run'.[/yellow]")

    skills_path = home_dir / "discovered_skills.json"
    if skills_path.exists():
        skills = json.loads(skills_path.read_text(encoding="utf-8"))
        console.print(f"[green]Discovered skills ({len(skills)}):[/green] " + ", ".join(s.get("name", "?") for s in skills))

    router_path = home_dir / "router_policy.json"
    if router_path.exists():
        policy = json.loads(router_path.read_text(encoding="utf-8"))
        console.print(f"[green]Router policy mappings:[/green] {policy.get('policy_map', {})}")


@rsi_group.command("evolve")
@click.option("--generations", type=click.IntRange(1, 50), default=3, show_default=True)
@click.option("--population", type=click.IntRange(2, 50), default=6, show_default=True)
@click.option(
    "--query",
    default="Research latest AI agent architectures and verify with tools",
    show_default=True,
    help="Sample query used to simulate dual-process rollouts.",
)
def rsi_evolve(generations: int, population: int, query: str) -> None:
    """Run Stage 7 evolutionary strategy search + world-model rollout planning."""
    from ultron.learning.cognitive_research import (
        CognitiveCoordinator,
        EvolutionaryPromptSearch,
        WorldModelPredictor,
    )
    from ultron.traces.store import TraceStore

    console = Console()
    cfg = load_config()
    home_dir = get_config_dir()
    trace_store = TraceStore(cfg.traces.db_path)
    try:
        traces = trace_store.list_traces(limit=500)
    finally:
        trace_store.close()

    wm = WorldModelPredictor(home_dir=home_dir)
    ingested = wm.fit_from_traces(traces)
    evo = EvolutionaryPromptSearch(home_dir=home_dir, max_population=population)
    for _ in range(generations):
        evo.evolve_generation(
            lambda g: (
                wm.predict(query, g.strategy_key, exploration_c=0.0, genome=g).expected_success,
                wm.predict(query, g.strategy_key, exploration_c=0.0, genome=g).expected_latency,
                float(g.tool_budget) * 0.001,
            )
        )
    coord = CognitiveCoordinator(world_model=wm, evolution=evo)
    plan = coord.plan(query)

    table = Table(title=f"Stage 7 Evolution ({generations} gens, {ingested} traces)")
    table.add_column("Genome", style="cyan")
    table.add_column("Agent")
    table.add_column("Turns", justify="right")
    table.add_column("Temp", justify="right")
    table.add_column("Fitness", justify="right")
    for g in evo.pareto_frontier():
        table.add_row(
            g.genome_id,
            g.agent_type,
            str(g.max_turns),
            str(g.temperature),
            str(g.scalar_fitness),
        )
    console.print(table)
    console.print(
        f"[green]Cognitive Plan:[/green] mode={plan.mode}, "
        f"strategy={plan.chosen_strategy}, expected_success={plan.prediction.expected_success}"
    )


__all__ = ["rsi_group"]
