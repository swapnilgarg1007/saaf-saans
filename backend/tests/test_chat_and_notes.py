"""Second review: the chat must answer the question that was asked, and "until" notes must not over-block."""
import os
import sys

import pytest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "src"))

from agent import fallback_decisions  # noqa: E402
from answers import rules_answer  # noqa: E402
from planner import note_busy, plan_day  # noqa: E402

PAPA = {"id": "p1", "name": "Papa", "type": "asthma_heart"}
AARAV = {"id": "p2", "name": "Aarav", "type": "child"}
ME = {"id": "p3", "name": "Me", "type": "healthy_adult"}
# Bad morning, clean 1 to 4 PM, just inside the limit until 5 PM, very poor after that.
HOURLY = {**{h: 95 for h in range(24)}, 12: 70, 13: 48, 14: 43, 15: 41, 16: 58, 17: 59, 18: 106, 19: 140, 20: 120}


def _walk(earliest="06:00", latest="18:00"):
    return {"id": "a1", "activity": "Walk", "kind": "exercise", "usual_start": "07:00", "duration_min": 45,
            "people": ["p1"], "window": {"earliest": earliest, "latest": latest}}


def _ask(question, plan=None, person=PAPA, not_before=0):
    planned = plan_day([person], [plan or _walk()], HOURLY, not_before)
    return rules_answer(question, planned, HOURLY, fallback_decisions(planned), not_before)


@pytest.mark.parametrize("q", ["Can Papa go now?", "Can Papa go right now?", "क्या पापा अभी जा सकते हैं?"])
def test_now_is_the_current_time_when_planning_today(q):
    a = _ask(q, not_before=8 * 60)
    assert a.startswith(("Better not. At 8 AM", "बेहतर है नहीं। सुबह 8 बजे")), a


def test_now_on_another_days_plan_is_not_a_yes():
    a = _ask("Can Papa go now?")
    assert "another day" in a and "Yes" not in a


def test_noon_midnight_and_half_past():
    assert _ask("Can Papa go at noon?").startswith("Better not. At 12 PM")
    assert _ask("Can Papa go at midnight?").startswith("There's no forecast for 12 AM")
    assert "At 3:30 PM" in _ask("Can Papa go at half past 3?")
    assert "3 PM" in _ask("Can Papa go at 3?")


@pytest.mark.parametrize("q", ["Should Papa take his dog along?", "Can Papa run instead?", "Can Papa go before breakfast?",
                               "What should Papa wear?", "क्या पापा कुत्ते को ले जा सकते हैं?"])
def test_a_question_the_rules_do_not_know_never_gets_a_yes(q):
    a = _ask(q)
    assert a is None or not a.startswith(("Yes", "हाँ")), a


def test_after_school_means_the_evening():
    plan = {**_walk(), "people": ["p2"]}
    assert "At 6 PM" in _ask("Can Aarav play at 6 after school?", plan, AARAV)


def test_partly_fine_evening_says_so():
    a = _ask("Is the evening air fine for Papa?")
    assert a.startswith("Only around 4 PM") and "above it" in a and "Poor" in a, a
    hi = _ask("क्या पापा शाम को जा सकते हैं?")
    assert hi.startswith("सिर्फ़ शाम 4 बजे") and "ज़्यादा" in hi


@pytest.mark.parametrize("q", ["Papa has chest tightness, can he go at 3?", "Papa's chest feels heavy, can he walk?",
                               "Papa has difficulty breathing, can he go at 3?", "पापा के सीने में जकड़न है, क्या वे 3 बजे जाएँ?"])
def test_chest_symptoms_go_to_a_doctor(q):
    a = _ask(q)
    assert "doctor" in a or "डॉक्टर" in a, a


def test_indoor_plan_talks_about_its_window_not_the_whole_day():
    narrow = _walk("06:00", "09:00")
    a = _ask("Can Papa go at 8?", narrow)
    assert "6 AM to 9 AM" in a and "today" not in a and "indoors" in a
    a = _ask("Can Papa go at 3 PM?", narrow)
    assert a.startswith("Yes.") and "outside the 6 AM to 9 AM window" in a
    a = _ask("What's the cleanest hour for Papa?", narrow)
    assert "indoors" in a and "plan suggests" not in a


def test_until_notes():
    assert note_busy("practice until 8 AM", 390, 90, "sport") == []
    assert note_busy("practice until 8 PM", 18 * 60 + 30, 90, "sport") == []
    assert note_busy("office until 6 PM", 540, 40, "commute") == [(580, 1080)]
    assert note_busy("school until 2 PM", 390, 60, "sport") == [(450, 840)]   # cricket first, then school
    assert note_busy("school until 2 PM", 16 * 60, 60, "sport") == [(360, 840)]


def test_office_until_note_keeps_the_commute():
    plan = {"id": "a1", "activity": "Commute", "kind": "commute", "usual_start": "09:00", "duration_min": 40,
            "people": ["p3"], "note": "office until 6 PM", "window": {"earliest": "08:00", "latest": "10:40"}}
    planned = plan_day([ME], [plan], HOURLY)
    assert "error" not in planned["plans"][0]
    assert planned["plans"][0]["default"]["start"] in ("08:00", "09:00")


@pytest.mark.parametrize("q", ["Can Papa go at 3pm or 6pm?", "Can Papa go at 3 or 6?"])
def test_two_times_get_two_verdicts(q):
    a = _ask(q)
    assert "3 PM: about 47 µg/m³, within" in a and "6 PM: about 119 µg/m³, above" in a


@pytest.mark.parametrize("q", ["Can Papa go between 4 and 6?", "Can Papa go from 4 to 6 pm?", "Can Papa go 4-6?"])
def test_a_range_is_checked_all_the_way(q):
    a = _ask(q)
    assert a.startswith("Only") and "above it" in a, a


def test_cannot_make_it_offers_other_times():
    a = _ask("Papa can't go at 3, what else?")
    assert a.startswith("Other times") and "2 PM" in a and "3 PM" not in a and "6 PM" not in a
    assert _ask("Why can't Papa go at 8?").startswith("Better not")


def _family(question, not_before=0):
    plans = [_walk(), {"id": "a2", "activity": "Ride", "kind": "commute", "usual_start": "09:00", "duration_min": 40,
                       "people": ["p3"], "window": {"earliest": "08:00", "latest": "10:40"}}]
    planned = plan_day([PAPA, ME], plans, HOURLY, not_before)
    return rules_answer(question, planned, HOURLY, fallback_decisions(planned), not_before)


def test_questions_about_nobody_in_particular():
    a = _family("Is it safe to go out now?", 8 * 60)
    assert "At 8 AM" in a and "Above the limit for Papa (60)" in a and "Within the limit for you (120)" in a and "N95" in a
    a = _family("Is the air ok tonight?")
    assert "Above the limit for Papa (60), you (120)" in a
    assert "Yes" not in a


def test_over_the_limit_is_never_answered_with_just_a_mask():
    a = _ask("Can Papa go at 8 or 3?")
    assert "8 AM: about 95 µg/m³, above Papa's limit of 60, so better not." in a and "N95" not in a


def test_hindi_two_times_and_range():
    a = _ask("क्या पापा 3 या 6 बजे जा सकते हैं?")
    assert "3 बजे: PM2.5 लगभग 47" in a and "6 बजे: PM2.5 लगभग 119" in a and not a.startswith("हाँ")
    assert _ask("क्या पापा 4 से 6 बजे के बीच जा सकते हैं?").startswith("सिर्फ़")
