"""Live on Nova Pro, 20 Dec: "Papa walks at 7 every morning" came back with a 7:00 to 7:45 window, so the
demo day said "indoors" instead of moving the walk to 3 PM."""
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "src"))
import text_parser as tp  # noqa: E402

MEERA = ("Papa has asthma and walks at 7 every morning. Aarav is 10 and has cricket from 6:30 till 8, "
         "then school from 8 to 2. I ride my bike to office at 9.")


def run(plans, text=MEERA):
    people = [("Papa", "asthma_heart"), ("Aarav", "child"), ("Me", "healthy_adult")]
    day = tp.ParsedDay(people=[tp.ParsedPerson(name=n, type=t) for n, t in people],
                       plans=[tp.ParsedPlan(**p) for p in plans])
    return tp.to_request(day, text)


def test_window_that_is_just_the_slot_is_dropped():
    _, plans, _ = run([
        {"activity": "Morning walk", "kind": "exercise", "usual_start": "07:00", "duration_min": 45,
         "people": ["Papa"], "earliest": "07:00", "latest": "07:45"},
        {"activity": "Cricket practice", "kind": "sport", "usual_start": "06:30", "duration_min": 90,
         "people": ["Aarav"], "earliest": "06:30", "latest": "08:00", "note": "School from 8 AM to 2 PM"},
    ])
    assert plans[0]["window"]["latest"] > "12:00"
    assert plans[1]["window"]["latest"] > "12:00"


def test_a_real_window_is_kept():
    text = "Papa walks at 7, and he must be back before 9."
    _, plans, _ = run([{"activity": "Morning walk", "kind": "exercise", "usual_start": "07:00", "duration_min": 45,
                        "people": ["Papa"], "earliest": "06:00", "latest": "09:00"}], text)
    assert plans[0]["window"] == {"earliest": "06:00", "latest": "09:00"}


def test_no_window_is_unchanged():
    _, plans, _ = run([{"activity": "Morning walk", "kind": "exercise", "usual_start": "07:00", "duration_min": 45,
                        "people": ["Papa"]}])
    assert plans[0]["window"]["earliest"] <= "07:00" and plans[0]["window"]["latest"] > "12:00"
