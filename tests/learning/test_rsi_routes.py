"""Tests for ``/v1/rsi/*`` HTTP endpoints."""

from __future__ import annotations

import os
import time
from pathlib import Path

from fastapi import FastAPI
from fastapi.testclient import TestClient

from ultron.core.types import StepType, Trace, TraceStep
from ultron.server.rsi_routes import router as rsi_router
from ultron.traces.store import TraceStore


def _make_app(tmp_path: Path) -> tuple[FastAPI, TraceStore]:
    app = FastAPI()
    app.include_router(rsi_router)
    store = TraceStore(tmp_path / "traces.db")
    now = time.time()
    for i in range(3):
        t = Trace(
            query=f"research topic {i}",
            agent="orchestrator",
            model="fast-model",
            engine="jarvis_brain",
            result="ok",
            outcome="success",
            started_at=now,
            ended_at=now + 0.5,
            total_latency_seconds=0.5,
        )
        t.add_step(
            TraceStep(
                step_type=StepType.TOOL_CALL,
                timestamp=now,
                duration_seconds=0.1,
                input={"tool": "web_search"},
                output={"result": "hits"},
            )
        )
        t.add_step(
            TraceStep(
                step_type=StepType.TOOL_CALL,
                timestamp=now,
                duration_seconds=0.1,
                input={"tool": "file_write"},
                output={"result": "saved"},
            )
        )
        store.save(t)
    app.state.trace_store = store
    app.state.rsi_home_dir = tmp_path
    app.state.rsi_search_fn = lambda q: f"Summary for {q}"
    return app, store


def test_rsi_routes_run_status_and_plan(tmp_path: Path) -> None:
    tmp_path.mkdir(parents=True, exist_ok=True)
    prev_home = os.environ.get("OPENJARVIS_HOME")
    os.environ["OPENJARVIS_HOME"] = str(tmp_path)
    app, store = _make_app(tmp_path)
    try:
        client = TestClient(app)

        run_resp = client.post(
            "/v1/rsi/run",
            json={"topics": ["agi world models"], "enable_evolution": True},
        )
        assert run_resp.status_code == 200, run_resp.text
        run_data = run_resp.json()
        assert run_data["acquired_topics"] == 1
        assert run_data["accepted"] is True
        assert run_data["world_model_ingested"] >= 3

        status_resp = client.get("/v1/rsi/status")
        assert status_resp.status_code == 200, status_resp.text
        status_data = status_resp.json()
        assert len(status_data["cycles"]) == 1
        assert status_data["world_model"]["transition_count"] > 0
        assert len(status_data["evolution_frontier"]) >= 1

        plan_resp = client.post(
            "/v1/rsi/plan",
            json={"query": "Solve this integral equation"},
        )
        assert plan_resp.status_code == 200, plan_resp.text
        plan_data = plan_resp.json()
        assert plan_data["mode"] in ("system1", "system2")
        assert plan_data["query_class"] == "math"
        assert "chosen_strategy" in plan_data
    finally:
        store.close()
        if prev_home is None:
            os.environ.pop("OPENJARVIS_HOME", None)
        else:
            os.environ["OPENJARVIS_HOME"] = prev_home
