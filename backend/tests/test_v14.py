"""Found by testing v13 on the live backend, with the real Nova Lite."""
import random

import pytest

from test_v13 import DELHI, PEOPLE, _parse, agent_mod, ask, plan, planner, run, with_agent
from answers import MEDICAL_ANSWER, MEDICAL_ANSWER_HI
from voice import line_for

FAMILY = [plan(), plan("p2", "a2", "06:30", 90, "sport", "School 8 to 2", activity="Cricket"),
          plan("p3", "a3", "09:00", 40, "commute", activity="Bike commute", window=("08:00", "10:40"))]


@pytest.mark.parametrize("q", [
    "Papa ko saans lene mein dikkat ho rahi hai", "Papa saans nahi le pa rahe", "Papa is struggling to breathe", "it hurts to breathe",
    "Aarav is breathing fast", "his lips are blue", "Papa ki saans phool rahi hai", "Papa fainted", "dum ghut raha hai", "Papa can not breathe at 3 PM"])
def test_breathing_trouble_always_gets_the_medical_answer(q):
    assert ask(q) == MEDICAL_ANSWER


def test_breathing_trouble_in_hindi_and_no_false_alarm():
    assert ask("पापा को साँस लेने में दिक्कत है") == ask("पापा सांस नहीं ले पा रहे") == MEDICAL_ANSWER_HI
    assert ask("Can Papa breathe better at 3 PM?").startswith("Yes.")


@pytest.mark.parametrize("activity,note", [("Scooter ride home", "Commute from office at 6 PM"), ("Ghar wapas", ""), ("Return trip", ""), ("Commute", "Walks home at 6")])
def test_nobody_leaves_work_early_for_cleaner_air(activity, note):
    planned, (ride,) = run(plan("p3", start="18:00", dur=40, kind="commute", activity=activity, note=note, window=("17:00", "19:40")))
    assert ride["suggested_start"] >= "18:00" and all(o["start"] >= "18:00" for o in planned["plans"][0]["all_options"])


def test_a_ride_to_work_is_not_a_trip_home():
    for activity in ("Ride from home to office", "Leave home for office", "Bike commute"):
        planned, _ = run(plan("p3", start="09:00", dur=40, kind="commute", activity=activity, window=("08:00", "10:40")))
        assert "08:00" in {o["start"] for o in planned["plans"][0]["all_options"]}


def test_a_much_dirtier_pick_by_the_agent_is_replaced(monkeypatch):
    d = {"id": "a1", "busy": [], "status": "moved", "start": "13:00", "reason": "Move Papa's walk from 7 AM to 1 PM, when PM2.5 drops from about 92 to 46."}
    (p,) = with_agent(monkeypatch, d, plan())
    assert p["suggested_start"] == "13:00" and p["reason_source"] == "agent"  # 3 µg/m³ apart: its choice stands
    d = {**d, "start": "12:00", "reason": "Move Aarav's cricket from 7 AM to 12 PM, when PM2.5 drops from about 92 to 52."}
    (p,) = with_agent(monkeypatch, d, plan("p2", dur=60, kind="sport", note="Doctor appointment at 3pm", activity="Cricket"))
    assert p["suggested_start"] == "14:00" and p["reason_source"] == "rules"


def test_the_health_label_never_shows_in_a_reason(monkeypatch):
    d = {"id": "a1", "busy": [], "status": "moved", "start": "15:00",
         "reason": "Move Papa (Asthma or heart condition)'s walk from 7 AM to 3 PM, when PM2.5 drops from about 92 to 43."}
    (p,) = with_agent(monkeypatch, d, plan())
    assert p["reason"].startswith("Move Papa's walk from 7 AM") and p["reason_source"] == "agent"


def test_awkward_model_wording_is_replaced(monkeypatch):
    for reason in ("Papa's usual walk at 7 AM is not allowed, so move it to 3 PM when PM2.5 is 43.", "You, move Papa's walk to 3 PM, when PM2.5 is about 43 instead of 92."):
        (p,) = with_agent(monkeypatch, {"id": "a1", "busy": [], "status": "moved", "start": "15:00", "reason": reason}, plan())
        assert p["reason_source"] == "rules" and p["suggested_start"] == "15:00"


def test_the_card_names_one_cleanest_time():
    """Live, Delhi today: the card said 3 PM at 70, the box under it 2 PM."""
    day = {**{h: 150.0 for h in range(24)}, 14: 71.0, 15: 70.0, 16: 69.0}
    _, (walk,) = run(plan(), hourly=day)
    assert walk["status"] == "indoor_swap" and walk["if_must"]["start"] == walk["suggested_start"]
    assert walk["if_must"]["avg_pm2_5"] == walk["avg_pm2_5"]


def test_someone_the_model_forgot_to_list_is_added():
    people, plans, warnings = _parse("My wife is pregnant and walks at 7 am, our baby goes to the park at 5 pm", [("Me", "healthy_adult"), ("Wife", "pregnant")],
                                     {"activity": "Walk", "usual_start": "07:00", "people": ["my wife"]}, {"activity": "Park", "usual_start": "17:00", "people": ["our baby"]})
    assert [(p["name"], p["type"]) for p in people] == [("Wife", "pregnant"), ("Baby", "child")] and len(plans) == 2 and not warnings
    assert len({p["id"] for p in people}) == 2 and all(set(p["people"]) <= {x["id"] for x in people} for p in plans)


def test_everyday_questions_have_answers():
    assert "N95 or FFP2" in ask("Which mask should I buy?", *FAMILY)
    assert "one day" in ask("Is tomorrow better?", *FAMILY)
    assert ask("How much cleaner is the new time?", *FAMILY).startswith("Walk: about 53% cleaner (92 to 43")
    assert "until about 4:45 PM" in ask("until when can Papa stay out?", *FAMILY)
    assert "rather than the AQI" in ask("whats the aqi", *FAMILY) and "about 68" in ask("What is PM2.5 at 5 pm?", *FAMILY)
    assert "You're welcome" in ask("ok thanks") and "43 µg/m³" in ask("okay at 3?")
    a = ask("Should Dadi come along with Papa at 3?", *FAMILY)
    assert a.startswith("Yes.") and a.endswith("Dadi isn't in this plan, so this doesn't cover Dadi.")


def test_random_days_never_break_the_promises():
    """Whatever is typed: no crash, nothing unsafe outdoors, nothing during busy hours, every plan spoken."""
    rnd = random.Random(14)
    notes = ["", "School 8 to 2", "Office 9 to 6", "free 3 to 5 pm", "after 5pm only", "before 9 am", "only evenings", "स्कूल 8 से 2", "tuition 4-6", "no school today", "???", "8"]
    for _ in range(3000):
        day = {h: round(rnd.uniform(10, 320), 1) for h in range(24)}
        plans = []
        for i in range(rnd.randint(1, 4)):
            a = rnd.randrange(5 * 60, 18 * 60, 30)
            dur = rnd.choice([15, 45, 60, 90, 150])
            z = min(a + dur + rnd.randrange(0, 600, 30), 24 * 60 - 1)
            hhmm = lambda m: f"{m // 60:02d}:{m % 60:02d}"
            plans.append(plan(rnd.sample(["p1", "p2", "p3"], rnd.randint(1, 2)), f"a{i}", hhmm(rnd.randrange(300, 1290, 15)), dur,
                              rnd.choice(["exercise", "sport", "commute", "other"]), rnd.choice(notes), (hhmm(a), hhmm(z)), rnd.choice(["Walk", "Ride home", "Cricket"])))
        planned, final = run(*plans, hourly=day, not_before=rnd.choice([0, 0, 600, 1000]))
        for p, f in zip(planned["plans"], final):
            if "error" in p:
                continue
            o = next((x for x in p["all_options"] + ([p["usual"]] if p["usual"] else []) if x["start"] == f["suggested_start"]), None)
            assert o, (p, f)
            if f["status"] in ("kept", "moved"):
                assert o["verdict"] != "unsafe", (p, f)
                spans = [(planner.to_minutes(a), planner.to_minutes(z)) for a, z in p["busy"]]
                assert not planner.clashes(planner.to_minutes(f["suggested_start"]), p["duration_min"], spans), (p, f)
            if f["status"] == "indoor_swap" and f["if_must"]:
                assert f["if_must"]["avg_pm2_5"] <= 90
            assert line_for(f, "en") and line_for(f, "hi") and f["reason"]
