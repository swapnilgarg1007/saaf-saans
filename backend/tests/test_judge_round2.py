"""Fixes from the second judge review: safer defaults, two-way station fade, commute mask tip, notes."""

import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "src"))

import planner  # noqa: E402
import stations  # noqa: E402
from rules import strictest  # noqa: E402


def test_nobody_going_uses_the_strict_limit_not_the_loose_one():
    assert strictest([]) == {"ideal": 30, "limit": 60}
    assert strictest(["unknown"]) == {"ideal": 30, "limit": 60}


def test_station_correction_fades_before_the_reading_too():
    hourly = {h: 100.0 for h in range(24)}
    reading = {"pm2_5": 150.0, "measured_at": "2026-12-19T12:00:00+05:30"}
    out, info = stations.adjust(hourly, "2026-12-19", 100.0, reading)
    assert out[12] == 150.0
    assert out[0] < 110 and out[23] < 110  # 12 hours away either side: mostly faded
    assert abs(out[9] - out[15]) < 0.2  # symmetric


def _plan(kind="exercise", note="", usual="07:00", people=("p1",)):
    return {"id": "a", "activity": "Ride", "kind": kind, "usual_start": usual, "duration_min": 60,
            "people": list(people), "note": note}


def test_commute_in_moderate_air_gets_a_mask_tip():
    hourly = {h: 75.0 for h in range(24)}
    people = [{"id": "p1", "name": "Meera", "type": "healthy_adult"}]
    p = planner.plan_day(people, [_plan("commute", usual="09:00")], hourly)["plans"][0]
    assert p["default"]["status"] == "kept"
    assert "N95" in planner.template_reason(p, "kept", p["default"]["start"])
    walk = planner.plan_day(people, [_plan("exercise", usual="09:00")], hourly)["plans"][0]
    assert "N95" not in planner.template_reason(walk, walk["default"]["status"], walk["default"]["start"])


def test_kept_reason_names_the_cleanest_time_when_it_differs():
    hourly = {h: 50.0 for h in range(24)}
    hourly[15] = hourly[16] = 45.0
    people = [{"id": "p1", "name": "Meera", "type": "healthy_adult"}]
    p = planner.plan_day(people, [_plan(usual="07:00")], hourly)["plans"][0]
    assert p["default"]["status"] == "kept"
    reason = planner.template_reason(p, "kept", "07:00")
    assert "45 at 15:00" in reason


def test_notes_around_noon_read_as_daytime():
    assert planner.note_busy("class 12 to 1") == [(720, 780)]
    assert planner.note_busy("school 9 to 12") == [(540, 720)]
    assert planner.note_busy("tuition 12:30 to 2") == [(750, 840)]
