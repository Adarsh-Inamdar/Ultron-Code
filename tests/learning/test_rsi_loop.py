"""Tests for jarvis_brain trace capture and closed-loop RSIEngine."""

from __future__ import annotations

import json
import time
from pathlib import Path
from unittest import mock

from click.testing import CliRunner

from ultron.cli import cli
from ultron.core.types import StepType, Trace, TraceStep
from ultron.learning.rsi_loop import RSIEngine, default_trace_eval
from ultron.learning.spec_search.checkpoint.store import CheckpointStore
from ultron.server import jarvis_brain
from ultron.traces.store import TraceStore


def _make_tool_trace(
    query: str,
    tools: list[str],
    *,
    model: str = "model-a",
    outcome: str = "success",
    latency: float = 0.5,
) -> Trace:
    now = time.time()
    trace = Trace(
        query=query,
        agent="jarvis",
        model=model,
        engine="jarvis_brain",
        result="done",
        outcome=outcome,
        started_at=now,
        ended_at=now + latency,
        total_latency_seconds=latency,
    )
    for tool_name in tools:
        trace.add_step(
            TraceStep(
                step_type=StepType.TOOL_CALL,
                timestamp=now,
                duration_seconds=0.1,
                input={"tool": tool_name},
                output={"result": "ok"},
            )
        )
    return trace


def test_jarvis_brain_records_trace_and_tool_steps(monkeypatch) -> None:
    from ultron.server import assistant_tools

    store = TraceStore(":memory:")
    monkeypatch.setattr(jarvis_brain, "_TRACE_STORE", store)
    monkeypatch.setattr(jarvis_brain, "_prefetch", lambda conv, last: None)
    monkeypatch.setattr(jarvis_brain, "_fast", lambda conv, last: None)
    monkeypatch.setattr(assistant_tools, "memory_facts", lambda: [])

    def fake_stream(convo):
        if len(convo) <= 2:
            return {
                "role": "assistant",
                "content": "",
                "tool_calls": [
                    {
                        "id": "call-1",
                        "type": "function",
                        "function": {"name": "search_web", "arguments": '{"query":"pune"}'},
                    }
                ],
            }
        yield "Found 3 updates."
        return {"role": "assistant", "content": "Found 3 updates."}

    monkeypatch.setattr(jarvis_brain, "_chat_stream", fake_stream)
    monkeypatch.setattr(jarvis_brain, "_run_tool", lambda conv, name, args, said="": "results")

    chunks = list(
        jarvis_brain.reply_stream(
            "conv-1",
            [{"role": "user", "content": "Search the latest updates"}],
        )
    )
    assert "Found 3 updates." in "".join(chunks)

    traces = store.list_traces(limit=10)
    assert len(traces) == 1
    recorded = traces[0]
    assert recorded.agent == "jarvis"
    assert recorded.outcome == "success"
    step_types = [s.step_type for s in recorded.steps]
    assert StepType.TOOL_CALL in step_types
    assert StepType.RESPOND in step_types
    assert recorded.steps[0].input["tool"] == "search_web"


def test_jarvis_brain_marks_busy_reply_as_failure(monkeypatch) -> None:
    from ultron.server import assistant_tools

    store = TraceStore(":memory:")
    monkeypatch.setattr(jarvis_brain, "_TRACE_STORE", store)
    monkeypatch.setattr(jarvis_brain, "_prefetch", lambda conv, last: None)
    monkeypatch.setattr(jarvis_brain, "_fast", lambda conv, last: None)
    monkeypatch.setattr(assistant_tools, "memory_facts", lambda: [])

    def busy_stream(convo):
        yield "My cloud brain is busy right now, boss. Ask me again in a moment."
        return {"role": "assistant", "content": "My cloud brain is busy right now, boss. Ask me again in a moment."}

    monkeypatch.setattr(jarvis_brain, "_chat_stream", busy_stream)

    list(jarvis_brain.reply_stream("conv-2", [{"role": "user", "content": "Yes?"}]))
    traces = store.list_traces(limit=10)
    assert len(traces) == 1
    assert traces[0].outcome == "failure"


def test_rsi_engine_acquires_knowledge_discovers_skills_and_accepts(tmp_path: Path) -> None:
    store = TraceStore(":memory:")
    for i in range(3):
        store.save(
            _make_tool_trace(
                f"check news topic {i}",
                ["web_search", "file_write"],
                model="fast-model",
                outcome="success",
            )
        )

    memory = mock.Mock()
    scores = iter([0.60, 0.75])
    engine = RSIEngine(
        trace_store=store,
        home_dir=tmp_path,
        memory_backend=memory,
        search_fn=lambda q: f"Verified summary for {q}",
        eval_fn=lambda: next(scores),
        min_improvement=0.05,
        skill_min_frequency=2,
        available_models=["fast-model"],
        default_model="fast-model",
    )

    report = engine.run_cycle(topics=["python reinforcement learning"])

    assert report.accepted is True
    assert report.rolled_back is False
    assert report.acquired_topics == 1
    assert "web_search_file_write" in report.discovered_skills
    assert report.eval_before == 0.60
    assert report.eval_after == 0.75
    memory.store.assert_called_once()

    skills_file = tmp_path / "discovered_skills.json"
    assert skills_file.exists()
    saved_skills = json.loads(skills_file.read_text(encoding="utf-8"))
    assert any(s["name"] == "web_search_file_write" for s in saved_skills)
    assert (tmp_path / "rsi_history.jsonl").exists()


def test_rsi_engine_rolls_back_on_regression(tmp_path: Path) -> None:
    store = TraceStore(":memory:")
    for i in range(6):
        store.save(
            _make_tool_trace(
                f"explain concept {i}",
                ["web_search", "think"],
                model="model-b",
                outcome="success",
            )
        )

    scores = iter([0.85, 0.70])  # regresses by 0.15 > max_regression (0.01)
    engine = RSIEngine(
        trace_store=store,
        home_dir=tmp_path,
        eval_fn=lambda: next(scores),
        max_regression=0.01,
        skill_min_frequency=2,
        available_models=["model-a", "model-b"],
        default_model="model-a",
    )

    report = engine.run_cycle()

    assert report.accepted is False
    assert report.rolled_back is True
    assert not (tmp_path / "discovered_skills.json").exists()
    assert engine.router_policy.policy_map == {}


def test_default_trace_eval_and_router_persistence(tmp_path: Path) -> None:
    store = TraceStore(":memory:")
    for i in range(6):
        store.save(
            _make_tool_trace(
                f"explain concept {i}",
                ["web_search", "think"],
                model="model-b",
                outcome="success",
            )
        )

    score = default_trace_eval(store)
    assert score == 1.0

    ckpt = CheckpointStore(tmp_path)
    engine = RSIEngine(
        trace_store=store,
        home_dir=tmp_path,
        eval_fn=lambda: default_trace_eval(store),
        checkpoint_store=ckpt,
        skill_min_frequency=2,
        available_models=["model-a", "model-b"],
        default_model="model-a",
    )
    report = engine.run_cycle()
    assert report.accepted is True
    assert report.router_updated is True
    assert (tmp_path / "router_policy.json").exists()

    # A second engine instance reloads persisted router mappings from disk.
    reloaded = RSIEngine(
        trace_store=store,
        home_dir=tmp_path,
        available_models=["model-a", "model-b"],
        default_model="model-a",
    )
    assert reloaded.router_policy.policy_map == engine.router_policy.policy_map


def test_rsi_cli_run_and_status(tmp_path: Path, monkeypatch) -> None:
    import os
    from ultron.cli import rsi_cmd

    tmp_path.mkdir(parents=True, exist_ok=True)
    prev_home = os.environ.get("OPENJARVIS_HOME")
    os.environ["OPENJARVIS_HOME"] = str(tmp_path)
    try:
        store = TraceStore(tmp_path / "traces.db")
        for i in range(2):
            store.save(
                _make_tool_trace(
                    f"summarize topic {i}",
                    ["web_search", "file_write"],
                    model="model-a",
                    outcome="success",
                )
            )

        engine = RSIEngine(
            trace_store=store,
            home_dir=tmp_path,
            search_fn=lambda q: f"Summary for {q}",
            eval_fn=lambda: default_trace_eval(store),
            skill_min_frequency=2,
        )
        monkeypatch.setattr(rsi_cmd, "_build_engine", lambda **kwargs: (engine, store))
        monkeypatch.setattr(rsi_cmd, "get_config_dir", lambda: tmp_path)

        runner = CliRunner()
        run_res = runner.invoke(cli, ["rsi", "run", "--topic", "self-improving ai", "--json"])
        assert run_res.exit_code == 0, run_res.output
        payload = json.loads(run_res.output)
        assert payload["acquired_topics"] == 1
        assert payload["accepted"] is True

        status_res = runner.invoke(cli, ["rsi", "status"])
        assert status_res.exit_code == 0, status_res.output
        assert "Discovered skills" in status_res.output
    finally:
        if prev_home is None:
            os.environ.pop("OPENJARVIS_HOME", None)
        else:
            os.environ["OPENJARVIS_HOME"] = prev_home


def test_default_web_search_reads_tool_result_content(tmp_path: Path, monkeypatch) -> None:
    from ultron.core.types import ToolResult
    from ultron.tools import web_search

    class FakeSearchTool:
        def execute(self, **kwargs):
            return ToolResult(tool_name="web_search", content="result body", success=True)

    monkeypatch.setattr(web_search, "WebSearchTool", FakeSearchTool)
    store = TraceStore(":memory:")
    engine = RSIEngine(trace_store=store, home_dir=tmp_path)
    assert engine._default_web_search("test query") == "result body"
