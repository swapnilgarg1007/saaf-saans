"""The chat must never answer about one person with another person's limit."""
import pytest

import handler
from agent import fallback_decisions
from answers import rules_answer

PEOPLE = [{"id": "p1", "name": "Papa", "type": "asthma_heart"}, {"id": "p2", "name": "Aarav", "type": "child"},
          {"id": "p3", "name": "Me", "type": "healthy_adult"}]


def plan(i, activity, kind, who, start, minutes, note=""):
    return {"id": i, "activity": activity, "kind": kind, "people": [who], "usual_start": start, "duration_min": minutes,
            "window": {"earliest": "06:00", "latest": "20:00"}, "note": note}


REQ = {"location": {"lat": 28.61, "lon": 77.21, "name": "Delhi"}, "replay": True, "people": PEOPLE,
       "plans": [plan("a1", "Morning walk", "exercise", "p1", "07:00", 45),
                 plan("a2", "Cricket", "sport", "p2", "06:30", 90, "School from 8 AM to 2 PM"),
                 plan("a3", "Bike ride to office", "commute", "p3", "09:00", 40)]}


def ask(question, req=REQ):
    _, hourly, _, _, planned = handler._prepare(req)
    return rules_answer(question, planned, hourly, fallback_decisions(planned))


@pytest.mark.parametrize("question", [
    "Can my grandma go at 3?", "Can my mother walk at 8?", "Is 3 PM ok for Dadi?", "Can my wife and Papa go at 3?",
    "Can Rohan go at 3?", "Can my friend play at 4?", "Will my son be okay in the evening?",
    "क्या दादी दोपहर 3 बजे जा सकती हैं?", "क्या मेरी माँ शाम को टहल सकती हैं?"])
def test_someone_not_in_the_plan_gets_no_verdict(question):
    answer = ask(question)
    assert "PM2.5" not in answer and "120" not in answer and "Yes" not in answer and "हाँ" not in answer
    assert "Papa" in answer and "Aarav" in answer  # says who the plan does have


@pytest.mark.parametrize("question", ["Can my father still go at 8?", "Can dad go at 8?", "क्या पिताजी सुबह 8 बजे जा सकते हैं?"])
def test_a_relative_who_is_in_the_plan_is_recognised(question):
    answer = ask(question)
    assert "Papa" in answer and "60" in answer and "93" in answer


def test_names_and_everyday_words_still_work():
    assert "43" in ask("Can my son Aarav play at 3?")
    assert "Aarav (60)" in ask("Can everyone go at 4?")
    assert "within your limit of 120" in ask("Can I go at 3?")
    assert "doctor" in ask("My grandma is coughing, can she go at 3?")


def test_nani_is_not_dadi():
    req = {**REQ, "people": [{"id": "p1", "name": "Dadi", "type": "elder"}] + PEOPLE[1:]}
    assert "can't tell who" in ask("Can Nani go at 3?", req)
    assert "Dadi's limit of 60" in ask("Can my grandma go at 3?", req)


def test_dirtier_air_is_never_called_cleaner():
    assert "cleaner" not in ask("Can I go at 3?")  # 3 PM is about 41, the planned 9 AM is about 88
    assert "साफ़ है" not in ask("क्या मैं दोपहर 3 बजे जा सकता हूँ?")
    assert "3 PM is still cleaner" in ask("Can Papa go at 1?")


def test_a_hindi_question_never_gets_the_english_fallback(monkeypatch):
    monkeypatch.setattr(handler, "answer_question", lambda *a: "no idea, 999")
    body = __import__("json").loads(handler.handle_ask({"request": REQ, "plans": [], "question": "आसमान नीला क्यों है"})["body"])
    assert "I can't answer" not in body["answer"]
