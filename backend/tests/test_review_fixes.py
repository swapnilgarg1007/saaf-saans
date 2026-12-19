"""Checks for the fixes from the full-app review."""
import copy
import json
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "src"))
os.environ["USE_AGENT"] = "false"

import handler  # noqa: E402
from answers import rules_answer  # noqa: E402

SAMPLE = json.load(open(os.path.join(os.path.dirname(__file__), "..", "sample_request.json")))


def req(**changes):
    r = copy.deepcopy(SAMPLE)
    r["replay"] = True
    r.update(changes)
    return r


def error_of(r):
    return handler._validate(r)


def test_bad_requests_are_refused():
    r = req(); r["plans"][1]["window"] = {"earliest": "18:00", "latest": "06:00"}
    assert "window" in error_of(r)
    r = req(); r["plans"][1]["people"] = []
    assert "person going" in error_of(r)
    r = req(); r["plans"][1]["people"] = ["nobody"]
    assert "isn't in the family" in error_of(r)
    r = req(); r["plans"][1]["kind"] = "flying"
    assert "kind" in error_of(r)
    r = req(); r["people"][0]["name"] = "x" * 100
    assert "names" in error_of(r)
    r = req(); r["plans"][0]["note"] = "x" * 1000
    assert "notes" in error_of(r)
    r = req(); r["location"]["lat"] = 200
    assert "out of range" in error_of(r)
    r = req(); r["people"].append(dict(r["people"][0]))
    assert "different id" in error_of(r)
    r = req(date="19/12/2026")
    assert "Date" in error_of(r)
    assert error_of(req()) is None


def _planned():
    r = req()
    _, hourly, _, _, planned = handler._prepare(r)
    final = json.loads(handler.handle_plan(r)["body"])["plans"]
    return planned, hourly, final


def test_rules_answer_for_a_time():
    planned, hourly, final = _planned()
    a = rules_answer("Can Papa still go at 8?", planned, hourly, final)
    assert a.startswith("Better not. At 8 AM") and "Papa's limit of 60" in a and "3 PM" in a


def test_rules_answer_for_cleanest_hour():
    planned, hourly, final = _planned()
    a = rules_answer("What's the cleanest hour?", planned, hourly, final)
    assert a.startswith("The cleanest hour is around 3 PM")


def test_rules_answer_gives_up_politely():
    planned, hourly, final = _planned()
    assert rules_answer("why?", planned, hourly, final) is None


def test_ask_falls_back_to_rules_when_the_agent_fails(monkeypatch):
    def boom(*a, **k):
        raise RuntimeError("bedrock down")
    monkeypatch.setattr(handler, "answer_question", boom)
    planned, hourly, final = _planned()
    body = json.loads(handler.handle_ask({"request": req(), "question": "Can Papa go at 8?", "plans": final})["body"])
    assert body["answer"].startswith("Better not.")


def test_passed_usual_time_gets_its_own_reason():
    from forecast import hourly_for_date, load_replay
    from planner import plan_day, template_reason
    r = req()
    hourly = hourly_for_date(load_replay(), "2026-12-19")
    out = plan_day(r["people"], r["plans"], hourly, not_before=10 * 60)
    walk = next(p for p in out["plans"] if p["id"] == "a2")
    assert walk["usual_time_gone"]
    reason = template_reason(walk, walk["default"]["status"], walk["default"]["start"])
    assert "has already passed" in reason and "today" not in reason


def test_today_offers_the_first_start_still_left():
    from forecast import hourly_for_date, load_replay
    from planner import plan_day
    r = req()
    hourly = hourly_for_date(load_replay(), "2026-12-19")
    commute = next(p for p in plan_day(r["people"], r["plans"], hourly, not_before=9 * 60 + 15)["plans"] if p["id"] == "a3")
    assert commute["default"]["start"] == "09:15"
    gone = next(p for p in plan_day(r["people"], r["plans"], hourly, not_before=9 * 60 + 30)["plans"] if p["id"] == "a3")
    assert "already passed today" in gone["error"]


def test_time_questions_never_reach_the_agent(monkeypatch):
    called = []
    monkeypatch.setattr(handler, "answer_question", lambda *a, **k: called.append(1) or "agent")
    planned, hourly, final = _planned()
    body = json.loads(handler.handle_ask({"request": req(), "question": "Can Papa still go at 8?", "plans": final})["body"])
    assert body["answer"].startswith("Better not.") and not called
    body = json.loads(handler.handle_ask({"request": req(), "question": "Should we wear masks outside?", "plans": final})["body"])
    assert body["answer"] == "agent" and called


def test_a_question_about_one_plan_gets_its_checked_reason():
    planned, hourly, final = _planned()
    a = rules_answer("Why was cricket moved?", planned, hourly, final)
    assert "3 PM" in a and "15:00" not in a and "school" in a.lower()


def test_agent_answers_with_other_times_are_dropped(monkeypatch):
    monkeypatch.setattr(handler, "answer_question", lambda *a, **k: "You could also go at 11 AM.")
    planned, hourly, final = _planned()
    body = json.loads(handler.handle_ask({"request": req(), "question": "Should we wear masks outside?", "plans": final})["body"])
    assert "11 AM" not in body["answer"] and "The plan above is still valid" in body["answer"]


def test_a_time_that_has_passed_today():
    planned, hourly, final = _planned()
    a = rules_answer("Can Papa still go at 8?", planned, hourly, final, not_before=9 * 60 + 30)
    assert a.startswith("8 AM has already passed today.") and "3 PM" in a
    a = rules_answer("What's the cleanest hour?", planned, hourly, final, not_before=16 * 60)
    assert "left today" in a and "3 PM" not in a
