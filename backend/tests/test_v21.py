"""Found while testing as a judge on 20 December."""
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "src"))

import strands  # noqa: E402

import agent as agent_mod  # noqa: E402
import handler  # noqa: E402
import planner  # noqa: E402
import routes  # noqa: E402


def test_the_chat_still_answers_when_one_plans_time_has_passed(monkeypatch):
    """In the afternoon, today's 9 AM commute comes back as {"id", "error"}. The AI's answers about the rest all failed."""
    asked = []

    class Agent:
        def __init__(self, **k):
            pass

        def __call__(self, prompt):
            asked.append(prompt)
            return "Papa can stretch at home."

    monkeypatch.setattr(strands, "Agent", Agent)
    monkeypatch.setattr(agent_mod.bedrock, "model", lambda *a, **k: None)
    hourly = {h: 80.0 for h in range(25)}
    people = [{"id": "p1", "name": "Papa", "type": "elder"}]
    plans = [{"id": i, "activity": a, "kind": "exercise", "usual_start": s, "duration_min": 45, "people": ["p1"], "window": {"earliest": s, "latest": "20:00" if i == "a1" else "10:00"}}
             for i, a, s in (("a1", "Walk", "16:00"), ("a2", "Yoga", "09:00"))]
    planned = planner.plan_day(people, plans, hourly, 14 * 60)
    assert "error" in planned["plans"][1]
    answer = agent_mod.answer_question("What else can Papa do?", planned, hourly, [{"id": "a1", "suggested_start": "16:00", "status": "indoor_swap"}, {"id": "a2"}])
    assert answer == "Papa can stretch at home." and "Walk" in asked[0] and "Yoga" not in asked[0]


def test_the_app_is_told_whether_there_is_a_map(monkeypatch):
    for style, ready in ((lambda: "https://maps", True), (lambda: None, False), (lambda: 1 / 0, False)):
        monkeypatch.setattr(routes, "map_style", style)
        got = handler.lambda_handler({"rawPath": "/warm", "requestContext": {"http": {"method": "GET"}}}, None)
        assert got["statusCode"] == 200 and f'"map": {str(ready).lower()}' in got["body"]


PEOPLE = [{"id": "p1", "name": "Papa", "type": "elder"}, {"id": "p2", "name": "Aarav", "type": "child"}, {"id": "p3", "name": "Meera", "type": "healthy_adult"}]


def _ask(question):
    import answers
    hourly = {h: 80.0 - 40 * (12 <= h <= 16) for h in range(25)}
    plans = [{"id": f"a{i}", "activity": a, "kind": "exercise", "usual_start": "07:00", "duration_min": 45, "people": [p], "window": {"earliest": "06:00", "latest": "20:00"}}
             for i, (a, p) in enumerate((("Walk", "p1"), ("Cricket", "p2"), ("Run", "p3")))]
    planned = planner.plan_day(PEOPLE, plans, hourly)
    return answers.rules_answer(question, planned, hourly, agent_mod.fallback_decisions(planned), 0)


def test_questions_a_judge_asks_first():
    assert "Frostbyte" in _ask("who made you") and "Frostbyte" in _ask("are you an AI?")
    for question in ("give me the plan in short", "show me the plan", "Tell me the whole plan"):
        assert _ask(question).startswith("Walk (Papa): 12 PM"), question
    assert "Aarav and Meera" in _ask("Can Dadi come along?") and "Papa, " in _ask("Can Dadi come along?")


def test_a_bare_number_is_explained_and_a_time_is_still_a_time():
    assert "Poor" in _ask("How bad is 91?") and "N95" in _ask("How bad is 91?")
    assert "within the limit for everyone" in _ask("Is 45 good?") and "Very Poor" in _ask("what does 180 mean?")
    for question in ("Is 7 am safe for Papa?", "Is 10 ok for Papa?", "Is 12 pm safe for Aarav?"):
        assert "CPCB scale" not in (_ask(question) or ""), question


def test_dropping_the_kids_is_named_like_a_plan():
    import text_parser
    assert text_parser._title("Drop kids to school") == "School drop-off" and text_parser._title("Dropping my daughter at school") == "School drop-off"


def test_the_chat_survives_a_day_with_no_plan_at_all():
    import answers
    hourly = {h: 80.0 for h in range(25)}
    plans = [{"id": "a1", "activity": "Walk", "kind": "exercise", "usual_start": "07:00", "duration_min": 45, "people": ["p1"], "window": {"earliest": "06:00", "latest": "09:00"}}]
    planned = planner.plan_day(PEOPLE, plans, hourly, 20 * 60)
    assert "error" in planned["plans"][0]
    for question in ("Can Dadi come along?", "Can Papa go at 25?", "give me the plan in short", "Can they go together?", "why?"):
        answers.rules_answer(question, planned, hourly, agent_mod.fallback_decisions(planned), 20 * 60)


def test_the_way_home_is_not_the_way_there():
    """Live on Nova Pro (v21): "back from office" became "Scooter to office", so the plan could ask someone to leave work early."""
    import text_parser as tp
    name = lambda said, text: tp._title(tp._own_words(said, text))  # noqa: E731
    for text in ("I ride my scooter back from office at 6 pm", "I leave office at 6 on my scooter", "main office se scooter par nikalta hun 6 baje"):
        assert name("Scooter to office", text) == "Scooter ride home", text
        assert planner.GOING_HOME.search(name("Scooter to office", text))
    assert name("Bike to office", "I ride my bike to office at 9") == "Bike ride to office"
    assert name("Bike to office", "I ride my bike to office at 9 and come back from office at 6") == "Bike ride to office"
    assert name("Drive to office", "I leave for office at 9") == "Drive to office"
    assert name("Walk to school", "Aarav walks to school at 8") == "Walk to school"
