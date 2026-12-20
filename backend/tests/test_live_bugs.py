"""Bugs found by testing the live app on 19 December. Offline, like the rest."""
import json
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "src"))

import pytest  # noqa: E402
import agent as agent_mod  # noqa: E402
import voice  # noqa: E402
from answers import MEDICAL_ANSWER, _find_time, numbers_are_real, rules_answer  # noqa: E402
from forecast import get_hourly  # noqa: E402
from planner import plan_day, to_minutes  # noqa: E402

with open(os.path.join(os.path.dirname(__file__), "..", "sample_request.json"), encoding="utf-8") as f:
    REQ = json.load(f)
HOURLY, _, _ = get_hourly(28.61, 77.21, "2026-12-19", True)
PLANNED = plan_day(REQ["people"], REQ["plans"], HOURLY)
FINAL = agent_mod.fallback_decisions(PLANNED)


def ask(q):
    return rules_answer(q, PLANNED, HOURLY, FINAL)


@pytest.mark.parametrize("question,hhmm", [
    ("Can Papa go at 8 in the evening?", "20:00"), ("Can Papa go at 6 tonight?", "18:00"),
    ("Can Papa still go at 8?", "08:00"), ("Can Papa go at 8 in the morning?", "08:00"),
    ("Can Papa go at 5 in the morning?", "05:00"), ("Can Papa go at 3?", "15:00"),
    ("Can Aarav play for 2 hours at 4?", "16:00"), ("Can all 3 of us go at 5?", "17:00"),
    ("Can Papa go at 11 am?", "11:00"), ("8:30 pm for Papa?", "20:30"),
])
def test_times_in_questions(question, hhmm):
    assert _find_time(question) == to_minutes(hhmm)


def test_chat_respects_school():
    assert ask("Can Aarav play cricket at 11?").startswith("Not at 11 AM") and "school" in ask("Can Aarav play cricket at 11?")
    assert ask("Can Aarav play cricket at 4?").startswith("Yes")


def test_chat_does_not_answer_a_different_question():
    assert ask("Should Papa take his inhaler?") == MEDICAL_ANSWER
    mask = ask("Is it safe to skip the mask for Papa?")
    assert "At 3 PM" in mask and "9 AM" not in mask and "limit of 60" in mask
    assert "Papa" in ask("Why was Papa's walk moved?")


def test_ai_answers_cannot_invent_numbers():
    assert numbers_are_real("At 3 PM PM2.5 is about 41, under the limit of 60.", PLANNED, HOURLY)
    assert not numbers_are_real("PM2.5 will be about 12 at 3 PM.", PLANNED, HOURLY)


def test_one_person_is_never_double_booked():
    plans = [{"id": "a1", "activity": "Cricket", "kind": "sport", "usual_start": "06:30", "duration_min": 90, "people": ["p1"]},
             {"id": "a2", "activity": "Cycling", "kind": "exercise", "usual_start": "07:00", "duration_min": 60, "people": ["p1"]},
             {"id": "a3", "activity": "Walk", "kind": "exercise", "usual_start": "07:00", "duration_min": 45, "people": ["p2"]}]
    out = agent_mod.fallback_decisions(plan_day(REQ["people"], plans, HOURLY))
    cricket, cycling, walk = out
    a, b = sorted([cricket, cycling], key=lambda p: p["suggested_start"])
    assert to_minutes(a["suggested_end"]) <= to_minutes(b["suggested_start"])
    assert walk["suggested_start"] == "15:00"  # someone else's plan isn't affected


def test_voice_makes_no_claim_about_the_whole_day():
    for lang in ("en", "hi"):
        for status in ("kept", "indoor_swap"):
            line = voice.line_for({"people": ["Papa"], "activity": "Walk", "status": status, "suggested_start": "15:00"}, lang)
            assert "all day" not in line and "of the day" not in line and "पूरे दिन" not in line


def test_text_rounds_like_the_chart():
    cricket = next(p for p in FINAL if p["id"] == "a1")
    assert cricket["avg_pm2_5"] == 45.7 and "to 46 " in cricket["reason"]


def test_false_cleanest_is_caught():
    p = next(x for x in PLANNED["plans"] if x["id"] == "a2")
    worse = next(o for o in p["options"] if o["start"] == "13:00")
    assert agent_mod._false_cleanest("It is the cleanest time.", p, worse)
    assert not agent_mod._false_cleanest("It is the cleanest time.", p, p["options"][0])


def test_wrong_half_claims_are_cut():
    cut = agent_mod._drop_half_claim
    assert cut("Move it to 3 PM, when PM2.5 drops from about 88 to 43 — nearly half the smog.") == "Move it to 3 PM, when PM2.5 drops from about 88 to 43."
    assert cut("Move it to 3 PM, when PM2.5 drops from about 91 to 41, more than half the smog.") == "Move it to 3 PM, when PM2.5 drops from about 91 to 41."
    assert cut("Move Papa's walk to 3 PM, when PM2.5 is 41.") == "Move Papa's walk to 3 PM, when PM2.5 is 41."


def test_hindi_answers_only_use_planned_times():
    from answers import hindi_times_are_real
    asked = "पापा 8 बजे जा सकते हैं?"
    assert hindi_times_are_real("8 बजे नहीं, 3 बजे जाएं।", asked, {900})
    assert not hindi_times_are_real("8 बजे नहीं, 12 बजे जाएं।", asked, {900})


def test_agent_cannot_give_one_person_another_persons_time(monkeypatch):
    import handler
    monkeypatch.setattr(handler, "answer_question", lambda *a, **k: "Papa can walk at 9 AM.")
    body = {"request": {**REQ, "replay": True}, "plans": FINAL, "question": "Will Papa enjoy it?"}
    assert "9 AM" not in json.loads(handler.handle_ask(body)["body"])["answer"]


def test_false_least_bad_is_caught():
    """Live on Nova Pro: a 9 AM commute was called "the least bad slot" while 10 AM was cleaner."""
    p = {"options": [{"start": "10:00", "avg_pm2_5": 140.3}, {"start": "08:00", "avg_pm2_5": 184.3}],
         "all_options": []}
    nine = {"start": "09:00", "avg_pm2_5": 168.6}
    assert agent_mod._false_cleanest("Your ride can't move, and 9 AM is the least bad slot, so wear an N95.", p, nine)
    assert agent_mod._false_cleanest("9 AM is the best time for it.", p, nine)
    assert not agent_mod._false_cleanest("Your ride can't move, so wear an N95 at 9 AM.", p, nine)
    assert not agent_mod._false_cleanest("10 AM is the least bad slot.", p, p["options"][0])


def test_indoor_reason_matches_card():
    """Live on Nova Pro: "done indoors at 2 PM ... cleanest outdoor PM2.5 is 74" while the card said 75."""
    assert agent_mod._AWKWARD.search("Papa's walk should be done indoors at 2 PM, as the cleanest is 75.")
    assert not agent_mod._AWKWARD.search("Papa should walk indoors: even the cleanest time, 2 PM, is about 75.")
