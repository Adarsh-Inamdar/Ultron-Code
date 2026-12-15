"""HTTP routes for Ultron's Recursive Self-Improvement (RSI) & Stage 7 engine."""

from __future__ import annotations

import json
import logging
import os
import threading
from dataclasses import asdict
from pathlib import Path
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, Request
from pydantic import BaseModel, Field

from ultron.core.config import load_config
from ultron.core.paths import get_config_dir
from ultron.learning.cognitive_research import (
    CognitiveCoordinator,
    EvolutionaryPromptSearch,
    WorldModelPredictor,
)
from ultron.learning.rsi_loop import RSIEngine, default_trace_eval

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/v1/rsi", tags=["rsi"])


class RSIRunRequest(BaseModel):
    """Payload for ``POST /v1/rsi/run``."""

    topics: List[str] = Field(default_factory=list)
    enable_grpo: bool = False
    enable_evolution: bool = True
    use_eval: bool = True
    min_improvement: float = 0.0
    max_regression: float = 0.01


class CognitivePlanRequest(BaseModel):
    """Payload for ``POST /v1/rsi/plan``."""

    query: str = Field(..., min_length=1)


def _home_dir(request: Request) -> Path:
    custom = getattr(request.app.state, "rsi_home_dir", None)
    return Path(custom) if custom is not None else get_config_dir()


def _read_json_safe(path: Path, default: Any) -> Any:
    if not path.exists():
        return default
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return default


@router.get("/status")
async def rsi_status(request: Request, limit: int = 20) -> Dict[str, Any]:
    """Return RSI cycle history, discovered skills, router policy, and Stage 7 state."""
    home = _home_dir(request)
    history_path = home / "rsi_history.jsonl"
    history: List[Dict[str, Any]] = []
    if history_path.exists():
        lines = [
            ln for ln in history_path.read_text(encoding="utf-8").splitlines() if ln.strip()
        ]
        for ln in lines[-max(1, limit) :]:
            try:
                history.append(json.loads(ln))
            except ValueError:
                continue

    skills = _read_json_safe(home / "discovered_skills.json", [])
    router_policy = _read_json_safe(home / "router_policy.json", {"policy_map": {}})
    wm = WorldModelPredictor(home_dir=home)
    evo = EvolutionaryPromptSearch(home_dir=home)
    return {
        "cycles": history,
        "discovered_skills": skills,
        "router_policy": router_policy,
        "world_model": {
            "transition_count": len(wm._transitions),
            "mean_calibration_error": wm.mean_calibration_error,
        },
        "evolution_frontier": [asdict(g) for g in evo.pareto_frontier()],
    }


@router.post("/run")
async def rsi_run(req: RSIRunRequest, request: Request) -> Dict[str, Any]:
    """Run one gated RSI cycle (knowledge -> learning -> evolution -> gate)."""
    home = _home_dir(request)
    trace_store = getattr(request.app.state, "trace_store", None)
    owns_store = False
    if trace_store is None:
        from ultron.traces.store import TraceStore

        cfg = load_config()
        trace_store = TraceStore(cfg.traces.db_path)
        owns_store = True

    memory_backend = getattr(request.app.state, "memory_backend", None)
    search_fn = getattr(request.app.state, "rsi_search_fn", None)
    eval_fn: Optional[Any] = (
        (lambda: default_trace_eval(trace_store)) if req.use_eval else None
    )

    try:
        engine = RSIEngine(
            trace_store=trace_store,
            home_dir=home,
            memory_backend=memory_backend,
            search_fn=search_fn,
            eval_fn=eval_fn,
            min_improvement=req.min_improvement,
            max_regression=req.max_regression,
            enable_grpo=req.enable_grpo,
            enable_evolution=req.enable_evolution,
        )
        report = engine.run_cycle(topics=req.topics)
        return report.to_dict()
    finally:
        if owns_store and hasattr(trace_store, "close"):
            trace_store.close()


@router.post("/plan")
async def cognitive_plan(req: CognitivePlanRequest, request: Request) -> Dict[str, Any]:
    """Select System-1 or System-2 strategy for a query using the Stage 7 coordinator."""
    home = _home_dir(request)
    wm = WorldModelPredictor(home_dir=home)
    evo = EvolutionaryPromptSearch(home_dir=home)
    coord = CognitiveCoordinator(world_model=wm, evolution=evo)
    plan = coord.plan(req.query)

    def _pred_dict(p: Any) -> Dict[str, Any]:
        return {
            "strategy_key": p.strategy_key,
            "query_class": p.query_class,
            "expected_success": p.expected_success,
            "expected_latency": p.expected_latency,
            "expected_steps": p.expected_steps,
            "uncertainty": p.uncertainty,
            "ucb_score": p.ucb_score,
        }

    return {
        "mode": plan.mode,
        "query_class": plan.query_class,
        "chosen_strategy": plan.chosen_strategy,
        "prediction": _pred_dict(plan.prediction),
        "alternatives": [_pred_dict(a) for a in plan.alternatives],
    }


def start_rsi_worker(
    app: Any,
    *,
    interval_seconds: float | None = None,
    topics: Optional[List[str]] = None,
) -> bool:
    """Start an optional background RSI worker thread when enabled by config or env."""
    if interval_seconds is None:
        raw_env = os.environ.get("OPENJARVIS_RSI_INTERVAL", "").strip()
        if raw_env:
            try:
                interval_seconds = float(raw_env)
            except ValueError:
                interval_seconds = 0.0
        else:
            try:
                cfg = load_config()
                if getattr(cfg.learning, "enabled", False) and getattr(
                    cfg.learning, "auto_update", False
                ):
                    interval_seconds = float(
                        max(60, int(getattr(cfg.learning, "update_interval", 3600)))
                    )
                else:
                    interval_seconds = 0.0
            except Exception:
                interval_seconds = 0.0

    if not interval_seconds or interval_seconds <= 0:
        return False

    stop_event = threading.Event()
    raw_topics = os.environ.get("OPENJARVIS_RSI_TOPICS", "")
    topic_list = (
        list(topics)
        if topics is not None
        else [t.strip() for t in raw_topics.split(",") if t.strip()]
    )

    def _run_loop() -> None:
        while not stop_event.wait(interval_seconds):
            trace_store = getattr(app.state, "trace_store", None)
            if trace_store is None:
                continue
            home = getattr(app.state, "rsi_home_dir", None) or get_config_dir()
            try:
                engine = RSIEngine(
                    trace_store=trace_store,
                    home_dir=home,
                    memory_backend=getattr(app.state, "memory_backend", None),
                    search_fn=getattr(app.state, "rsi_search_fn", None),
                    eval_fn=lambda: default_trace_eval(trace_store),
                    enable_evolution=True,
                )
                engine.run_cycle(topics=topic_list)
            except Exception as exc:
                logger.debug("Background RSI cycle failed: %s", exc)

    thread = threading.Thread(target=_run_loop, daemon=True, name="ultron-rsi-worker")
    app.state._rsi_stop_event = stop_event
    app.state._rsi_worker_thread = thread
    thread.start()
    return True


def stop_rsi_worker(app: Any) -> None:
    """Stop the background RSI worker thread if running."""
    stop_event = getattr(app.state, "_rsi_stop_event", None)
    thread = getattr(app.state, "_rsi_worker_thread", None)
    if stop_event is not None:
        stop_event.set()
    if thread is not None and thread.is_alive():
        thread.join(timeout=2.0)


__all__ = ["router", "start_rsi_worker", "stop_rsi_worker"]
