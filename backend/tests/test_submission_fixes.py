"""Fixes from the pre-submission review: the chat, honest reasons, bad days, commutes, notes,
late commutes, forecast outages, health limits and malformed requests."""
import json
import os
import sys
from unittest import mock

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "src"))

import agent  # noqa: E402
import handler  # noqa: E402
import voice  # noqa: E402
from agent import fallback_decisions  # noqa: E402
from answers import SAFETY_CLAIM, rules_answer  # noqa: E402
from planner import note_busy, plan_day  # noqa: E402
from rules import PERSON_TYPES  # noqa: E402
from text_parser import ParsedDay, to_request  # noqa: E402

FAMILY = [
    {"id": "p1", "name": "Papa", "type": "asthma_heart"},
    {"id": "p2", "name": "Aarav", "type": "child"},
    {"id": "p3", "name": "Meera", "type": "healthy_adult"},
]


def _day(values: dict[int, float], default: float) -> dict[int, float]:
    return {h: values.get(h, default) for h in range(24)}


def _plan(plans, hourly):
    planned = plan_day(FAMILY, plans, hourly)
    return planned, fallback_decisions(planned)


def _post(path, body):
    resp = handler.lambda_handler({"rawPath": path, "body": json.dumps(body)}, None)
    return resp["statusCode"], json.loads(resp["body"])


# 1. The chat must not call bad air safe.
BAD_EVENING = _day({13: 45, 14: 42, 15: 48}, 126)  # 122-130 "Very Poor" in the evening


def test_evening_question_on_a_very_poor_evening_says_no():
    plans = [{"id": "a1", "activity": "Cricket", "kind": "sport", "usual_start": "17:00", "duration_min": 60,
              "people": ["p2"], "window": {"earliest": "06:00", "latest": "20:00"}}]
    planned, final = _plan(plans, BAD_EVENING)
    for q in ("Will Aarav be okay in the evening?", "Can Aarav play tonight?", "क्या आरव शाम को खेल सकता है?"):
        a = rules_answer(q, planned, BAD_EVENING, final)
        assert a and (a.startswith("No.") or a.startswith("नहीं।")), (q, a)
        assert "60" in a


def test_morning_question_for_asthma_checks_the_morning():
    hourly = _day({14: 40, 15: 38}, 130)
    plans = [{"id": "a1", "activity": "Walk", "kind": "exercise", "usual_start": "07:00", "duration_min": 45,
              "people": ["p1"], "window": {"earliest": "06:00", "latest": "20:00"}}]
    planned, final = _plan(plans, hourly)
    a = rules_answer("Is morning better for Papa?", planned, hourly, final)
    assert a.startswith("No.") and "limit of 60" in a


def test_ai_answers_with_safety_claims_are_rejected():
    for text in ("Yes, Aarav will be fine in the evening.", "The air is satisfactory then.",
                 "Morning is better for Papa.", "हाँ, शाम ठीक है।"):
        assert SAFETY_CLAIM.search(text), text
    assert not SAFETY_CLAIM.search("PM2.5 at 3 PM is about 42 µg/m³.")


def test_ask_rejects_an_ai_safety_claim_end_to_end():
    req = json.load(open(os.path.join(os.path.dirname(__file__), "..", "sample_request.json")))
    req["replay"] = True
    with mock.patch.object(handler, "answer_question", return_value="Yes, the plan looks safe for everyone."), \
            mock.patch("answers.rules_answer", return_value=None):
        status, body = _post("/ask", {"request": req, "plans": [], "question": "Tell me about the smog"})
    assert status == 200 and "safe" not in body["answer"]


# 2. "Moved to cleaner air" must be true.
def test_a_move_forced_by_a_note_does_not_claim_cleaner_air():
    hourly = _day({14: 41, 15: 41, 16: 41, 18: 74, 19: 74}, 70)
    plans = [{"id": "a1", "activity": "Cricket", "kind": "sport", "usual_start": "15:00", "duration_min": 60,
              "people": ["p3"], "note": "Tuition from 2 to 5", "window": {"earliest": "06:00", "latest": "20:00"}}]
    _, final = _plan(plans, hourly)
    r = final[0]["reason"]
    assert "cleaner" not in r and "drops" not in r and "-" not in r.split("µg")[0], r
    assert "clashes with the note" in r


# 3. On a bad day the chat agrees with the plan.
def test_bad_day_chat_matches_indoor_plan():
    hourly = _day({15: 130}, 200)
    plans = [{"id": "a1", "activity": "Walk", "kind": "exercise", "usual_start": "07:00", "duration_min": 45,
              "people": ["p1"], "window": {"earliest": "06:00", "latest": "20:00"}}]
    planned, final = _plan(plans, hourly)
    assert final[0]["status"] == "indoor_swap"
    a = rules_answer("Can Papa walk at 7?", planned, hourly, final)
    assert "better time" not in a and "indoors" in a


# 4. Commutes take the cleaner nearby time.
def test_unsafe_commute_takes_the_cleaner_nearby_time():
    hourly = _day({9: 282, 10: 70}, 300)
    plans = [{"id": "a1", "activity": "Bike commute", "kind": "commute", "usual_start": "09:00", "duration_min": 40,
              "people": ["p1"], "window": {"earliest": "08:00", "latest": "10:40"}}]
    _, final = _plan(plans, hourly)
    f = final[0]
    assert f["status"] == "mask" and f["suggested_start"] == "10:00" and f["mask_advised"]
    assert "N95" in voice.line_for(f, "en") and "10 AM" in voice.line_for(f, "en")


# 5. Common school notes are read by the rules.
def test_common_school_notes_are_read():
    assert note_busy("School 8 AM to 2") == [(480, 840)]
    assert note_busy("7:30am-1:30") == [(450, 810)]
    assert note_busy("school until 2 PM") == [(360, 840)]
    hourly = _day({13: 20}, 80)
    plans = [{"id": "a1", "activity": "Cricket", "kind": "sport", "usual_start": "16:00", "duration_min": 60,
              "people": ["p2"], "note": "School 8 AM to 2", "window": {"earliest": "06:00", "latest": "20:00"}}]
    _, final = _plan(plans, hourly)
    assert final[0]["suggested_start"] != "13:00"


# 6. Late commutes work.
def test_ride_home_at_11_pm_plans():
    people, plans, _ = to_request(ParsedDay(people=[{"name": "Me", "type": "healthy_adult"}], plans=[
        {"activity": "Ride home", "kind": "commute", "usual_start": "23:00", "duration_min": 40, "people": ["Me"]}]))
    assert plans[0]["window"]["latest"] == "23:59"
    status, body = _post("/plan", {"people": people, "plans": plans, "location": {"lat": 28.6, "lon": 77.2},
                                   "replay": True, "no_agent": True})
    assert status == 200 and "error" not in body["plans"][0]


# 7. No Delhi numbers for Patna when the forecast is down.
def test_forecast_outage_returns_an_error_not_delhi():
    req = {"people": FAMILY[:1], "plans": [{"id": "a1", "activity": "Walk", "usual_start": "07:00", "people": ["p1"]}],
           "location": {"lat": 25.6, "lon": 85.1, "name": "Patna"}, "no_agent": True}
    with mock.patch("forecast._fetch_raw", side_effect=OSError("down")):
        import forecast
        forecast._RAW_CACHE.clear()
        status, body = _post("/plan", req)
    assert status == 503 and body["code"] == "forecast_unavailable"


# Health limits.
def test_children_and_elders_use_60():
    assert PERSON_TYPES["child"]["limit"] == 60 and PERSON_TYPES["elder"]["limit"] == 60


def test_healthy_commute_above_90_gets_a_mask():
    hourly = _day({}, 102)
    plans = [{"id": "a1", "activity": "Bike commute", "kind": "commute", "usual_start": "09:00", "duration_min": 40,
              "people": ["p3"], "window": {"earliest": "08:00", "latest": "10:40"}}]
    _, final = _plan(plans, hourly)
    assert final[0]["status"] == "mask" and "N95" in final[0]["reason"]
    assert "no need to move" not in voice.line_for(final[0], "en")


def test_healthy_walk_above_90_is_told_to_wear_an_n95():
    hourly = _day({}, 100)
    plans = [{"id": "a1", "activity": "Walk", "kind": "exercise", "usual_start": "07:00", "duration_min": 45,
              "people": ["p3"], "window": {"earliest": "06:00", "latest": "20:00"}}]
    _, final = _plan(plans, hourly)
    assert final[0]["status"] == "kept" and final[0]["mask_advised"] and "N95" in final[0]["reason"]
    assert "N95" in voice.line_for(final[0], "en")


# Chat details.
def test_symptoms_go_to_a_doctor():
    hourly = _day({}, 40)
    plans = [{"id": "a1", "activity": "Walk", "kind": "exercise", "usual_start": "15:00", "duration_min": 45,
              "people": ["p1"], "window": {"earliest": "06:00", "latest": "20:00"}}]
    planned, final = _plan(plans, hourly)
    for q in ("Papa is coughing, can he walk at 3 PM?", "Papa has a fever, can he go?", "पापा को खाँसी है, क्या वे 3 बजे जा सकते हैं?"):
        a = rules_answer(q, planned, hourly, final)
        assert "doctor" in a or "डॉक्टर" in a, (q, a)


def test_two_plans_for_one_person_are_told_apart():
    hourly = _day({15: 40, 16: 40}, 50)
    plans = [{"id": "a1", "activity": "Cricket", "kind": "sport", "usual_start": "07:00", "duration_min": 60,
              "people": ["p2"], "window": {"earliest": "06:00", "latest": "20:00"}},
             {"id": "a2", "activity": "Football", "kind": "sport", "usual_start": "18:00", "duration_min": 60,
              "people": ["p2"], "window": {"earliest": "06:00", "latest": "20:00"}}]
    planned, final = _plan(plans, hourly)
    football = next(f for f in final if f["id"] == "a2")
    a = rules_answer("Why was Aarav's football moved?", planned, hourly, final)
    assert a.lower().startswith("football") and "2 PM" in a, a
    a = rules_answer("Why was Aarav's cricket moved?", planned, hourly, final)
    assert not a.lower().startswith("football"), a
    assert football["suggested_start"] == "14:00"


def test_malformed_requests_never_crash():
    good = json.load(open(os.path.join(os.path.dirname(__file__), "..", "sample_request.json")))
    good["replay"] = True
    bad_bodies = [
        ("/plan", {**good, "plans": [{"id": 5, "usual_start": "07:00", "people": ["p1"]}]}),
        ("/plan", {**good, "plans": [{"id": "a", "usual_start": "07:00", "people": [{"x": 1}]}]}),
        ("/plan", {**good, "plans": [{"id": "a", "usual_start": "07:00", "people": ["p1"], "activity": ["x"]}]}),
        ("/plan", {**good, "location": {"lat": 28, "lon": 77, "name": {"x": 1}}}),
        ("/ask", {"request": good, "question": 5}),
        ("/ask", {"request": good, "question": "Can Papa go at 8?", "plans": "x"}),
        ("/ask", {"request": good, "question": "Can Papa go at 8?",
                  "plans": [{"id": "a2", "suggested_start": 9, "avg_pm2_5": "x", "status": 1}]}),
        ("/parse", {"text": 5}),
        ("/speak", {"plans": [{"status": "kept", "suggested_start": "07:00", "activity": "x" * 5000}]}),
        ("/speak", {"plans": [{"status": "kept", "suggested_start": "07:00", "people": [1, 2]}]}),
    ]
    for path, body in bad_bodies:
        status, out = _post(path, body)
        assert status in (200, 400), (path, status, out)
        assert "error" in out or "answer" in out


def test_rejected_ai_reasons_are_logged(capsys):
    agent.log_rejected("a1", "number not in the forecast", "PM2.5 drops to 3")
    line = json.loads(capsys.readouterr().out.strip())
    assert line == {"event": "ai_rejected", "plan": "a1", "why": "number not in the forecast", "text": "PM2.5 drops to 3"}
