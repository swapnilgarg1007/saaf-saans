"""v14: Nova Lite now explains indoor and mask plans too (they were always rule wording), commutes only
move for a real gain, and a passed usual time is named on indoor cards. Offline, like the rest."""
import os
import sys

sys.path.insert(0, os.path.dirname(__file__))
sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "src"))

import agent as agent_mod  # noqa: E402
import planner  # noqa: E402
from test_v13 import BAD, DELHI, PEOPLE, plan, run, with_agent  # noqa: E402


def decision(**k):
    return agent_mod.Decision(**{"id": "a1", "busy": [], **k})


def test_a_good_indoor_reason_from_nova_lite_is_kept(monkeypatch):
    reason = "Papa should walk indoors today: even the cleanest outdoor air is about 73 µg/m³, above his limit of 60."
    (walk,) = with_agent(monkeypatch, decision(status="indoor_swap", start="14:00", reason=reason), plan(), hourly=BAD)
    assert walk["status"] == "indoor_swap" and walk["reason_source"] == "agent" and walk["decision_source"] == "agent"
    assert walk["reason"] == reason


def test_an_indoor_reason_may_name_the_least_bad_time_but_no_other(monkeypatch):
    ok = "Keep Papa's walk indoors: the cleanest air is about 73 µg/m³, over his limit of 60. If he must go out, 2 PM is the least bad."
    (walk,) = with_agent(monkeypatch, decision(status="indoor_swap", start="14:00", reason=ok), plan(), hourly=BAD)
    assert walk["reason_source"] == "agent"
    bad = "Keep Papa's walk indoors: the cleanest air is about 73 µg/m³, over his limit of 60. Try 6 PM instead."
    (walk,) = with_agent(monkeypatch, decision(status="indoor_swap", start="14:00", reason=bad), plan(), hourly=BAD)
    assert walk["reason_source"] == "rules" and walk["decision_source"] == "agent" and "6 PM" not in walk["reason"]


def test_an_indoor_reason_with_made_up_numbers_or_no_indoors_is_replaced(monkeypatch):
    for reason in ("Papa should stay indoors today: PM2.5 is about 33 µg/m³ outside, above his limit of 60.",
                   "Papa's walk should wait: the cleanest air today is about 73 µg/m³, above his limit of 60."):
        (walk,) = with_agent(monkeypatch, decision(status="indoor_swap", start="14:00", reason=reason), plan(), hourly=BAD)
        assert walk["reason_source"] == "rules" and walk["reason"] != reason


def test_a_mask_reason_must_mention_the_n95(monkeypatch):
    trip = plan("p3", start="09:00", dur=40, kind="commute", activity="Bike commute")
    planned = planner.plan_day(PEOPLE, [trip], BAD)
    d = planned["plans"][0]["default"]
    assert d["status"] == "mask"
    good = f"Your bike commute stays at 9 AM with PM2.5 about {planner.whole(planned['plans'][0]['usual']['avg_pm2_5'])} µg/m³, so wear an N95."
    (c,) = with_agent(monkeypatch, decision(status="mask", start=d["start"], reason=good), trip, hourly=BAD)
    assert c["reason_source"] == "agent"
    plain = good.replace(", so wear an N95", ", so take care")
    (c,) = with_agent(monkeypatch, decision(status="mask", start=d["start"], reason=plain), trip, hourly=BAD)
    assert c["reason_source"] == "rules" and "N95" in c["reason"]


def test_rules_only_plans_say_so():
    _, (walk,) = run(plan(), hourly=BAD)
    assert walk["reason_source"] == "rules" and walk["decision_source"] == "rules"


def test_a_commute_moves_only_for_a_real_gain():
    # 9 AM 123ish vs 10 AM 114ish (the live 20 December case): under 25% cleaner, so keep 9 AM with an N95.
    hourly = {**BAD, 9: 125.0, 10: 112.0}
    _, (c,) = run(plan("p3", start="09:00", dur=40, kind="commute", activity="Bike commute"), hourly=hourly)
    assert c["suggested_start"] == "09:00" and c["status"] == "mask"
    # A big gain still moves it.
    hourly = {**BAD, 9: 160.0, 10: 60.0, 11: 60.0}
    _, (c,) = run(plan("p3", start="09:00", dur=40, kind="commute", activity="Bike commute"), hourly=hourly)
    assert c["suggested_start"] == "10:00"


def test_an_indoor_card_says_the_usual_time_has_passed():
    _, (walk,) = run(plan(), hourly=BAD, not_before=9 * 60)
    assert walk["status"] == "indoor_swap" and walk["reason"].startswith("07:00 has already passed.")
