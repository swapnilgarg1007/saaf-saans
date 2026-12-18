"""Offline tests: rules, planner, and the agent's safety checks (with a fake model).

Run from the backend folder:  python -m pytest -q tests
"""

import json
import os
import sys
from types import SimpleNamespace

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "src"))

import pytest  # noqa: E402
import strands  # noqa: E402

import agent as agent_mod  # noqa: E402
import handler  # noqa: E402
from forecast import get_hourly  # noqa: E402
from planner import plan_day  # noqa: E402
from rules import category, strictest  # noqa: E402

with open(os.path.join(os.path.dirname(__file__), "..", "sample_request.json"), encoding="utf-8") as f:
    REQ = json.load(f)
HOURLY, DATE, _ = get_hourly(28.61, 77.21, "2026-12-19", replay=True)
PLANNED = plan_day(REQ["people"], REQ["plans"], HOURLY)


def fake_agent(decisions):
    class FakeAgent:
        def __init__(self, *a, **k):
            pass

        def __call__(self, prompt, structured_output_model=None, **k):
            out = structured_output_model(decisions=[agent_mod.Decision(**d) for d in decisions])
            return SimpleNamespace(structured_output=out)
    return FakeAgent


def test_categories():
    assert category(25)["category"] == "Good"
    assert category(95)["category"] == "Poor"
    assert category(300)["category"] == "Severe"
    assert strictest(["healthy_adult", "asthma_heart"])["limit"] == 60


def test_planner_moves_walk_to_afternoon():
    walk = next(p for p in PLANNED["plans"] if p["id"] == "a2")
    assert walk["default"]["status"] == "moved"
    assert walk["default"]["start"] == "15:00"
    assert walk["default"]["drop_pct"] >= 50


def test_agent_choice_respecting_note_is_accepted(monkeypatch):
    monkeypatch.setattr(strands, "Agent", fake_agent([
        {"id": "a1", "status": "moved", "start": "16:00", "reason": "Move Aarav's cricket to 16:00, after school: PM2.5 about 52 instead of 88."},
        {"id": "a2", "status": "moved", "start": "15:00", "reason": "Move Papa's walk to 15:00, when PM2.5 falls from 91 to 41."},
        {"id": "a3", "status": "kept", "start": "09:00", "reason": "Meera's commute can't move much, and 09:00 is the cleanest slot in her window."},
    ]))
    plans, used = agent_mod.plan_with_agent(PLANNED, DATE, "Delhi")
    assert used
    cricket = next(p for p in plans if p["id"] == "a1")
    assert cricket["suggested_start"] == "16:00" and cricket["reason_source"] == "agent"


def test_invented_time_falls_back(monkeypatch):
    monkeypatch.setattr(strands, "Agent", fake_agent([
        {"id": "a1", "status": "moved", "start": "11:11", "reason": "Made up."},
    ]))
    plans, _ = agent_mod.plan_with_agent(PLANNED, DATE, "Delhi")
    cricket = next(p for p in plans if p["id"] == "a1")
    assert cricket["suggested_start"] == "14:00" and cricket["reason_source"] == "rules"


def test_invented_number_in_reason_is_replaced(monkeypatch):
    monkeypatch.setattr(strands, "Agent", fake_agent([
        {"id": "a2", "status": "moved", "start": "15:00", "reason": "PM2.5 will be 12 at 15:00, perfectly clean."},
    ]))
    plans, _ = agent_mod.plan_with_agent(PLANNED, DATE, "Delhi")
    walk = next(p for p in plans if p["id"] == "a2")
    assert "perfectly clean" not in walk["reason"] and walk["reason_source"] == "rules"


def test_unsafe_slot_is_blocked():
    req = {**REQ, "plans": [{"id": "c1", "activity": "Evening jog", "usual_start": "21:00", "duration_min": 60,
                             "people": ["p2"], "window": {"earliest": "20:00", "latest": "23:00"}}]}
    planned = plan_day(req["people"], req["plans"], HOURLY)
    assert planned["plans"][0]["default"]["status"] == "indoor_swap"


def test_mask_is_only_for_commutes(monkeypatch):
    monkeypatch.setattr(strands, "Agent", fake_agent([
        {"id": "a2", "status": "mask", "start": "07:00", "reason": "Papa can walk at 07:00 with an N95."},
    ]))
    plans, _ = agent_mod.plan_with_agent(PLANNED, DATE, "Delhi")
    walk = next(p for p in plans if p["id"] == "a2")
    assert walk["status"] == "moved" and walk["suggested_start"] == "15:00"


def test_status_must_match_the_time(monkeypatch):
    monkeypatch.setattr(strands, "Agent", fake_agent([
        {"id": "a2", "status": "kept", "start": "15:00", "reason": "Keep it."},
    ]))
    plans, _ = agent_mod.plan_with_agent(PLANNED, DATE, "Delhi")
    walk = next(p for p in plans if p["id"] == "a2")
    assert walk["status"] == "moved" and walk["reason_source"] == "rules"


def post(path, body):
    resp = handler.lambda_handler({"rawPath": path, "body": json.dumps(body)}, None)
    return resp["statusCode"], json.loads(resp["body"])


def test_bad_input_returns_400():
    good = REQ["plans"][0]
    for change in ({"usual_start": "abc"}, {"duration_min": ""}, {"duration_min": 0}, {"window": {"earliest": "6"}}):
        status, body = post("/plan", {**REQ, "replay": True, "no_agent": True, "plans": [{**good, **change}]})
        assert status == 400 and body["error"]
    assert post("/plan", [])[0] == 400
    assert post("/ask", [])[0] == 400


def test_frontend_mock_matches_the_real_response():
    """The frontend's mock file must be exactly what the API returns for the sample request."""
    path = os.path.join(os.path.dirname(__file__), "..", "..", "frontend", "src", "mock", "plan-response.json")
    if not os.path.exists(path):
        pytest.skip("frontend not present")
    with open(path, encoding="utf-8") as f:
        mock = json.load(f)
    status, real = post("/plan", {**REQ, "replay": True, "no_agent": True})
    assert status == 200 and real == mock
    assert real["plans"][1]["original_avg_pm2_5"] == 90.8
