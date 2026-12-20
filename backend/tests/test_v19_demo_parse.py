"""Live on Nova Pro (v17): Meera's own example came back as cricket at 6:30 PM and a "Scooter ride home"."""
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "src"))
import text_parser as tp  # noqa: E402

MEERA = ("Papa has asthma and walks at 7 every morning. Aarav is 10 and has cricket from 6:30 till 8, "
         "then school from 8 to 2. I ride my bike to office at 9.")


def run(plans, text=MEERA):
    people = [("Papa", "asthma_heart"), ("Aarav", "child"), ("Me", "healthy_adult")]
    day = tp.ParsedDay(people=[tp.ParsedPerson(name=n, type=t) for n, t in people], plans=[tp.ParsedPlan(**p) for p in plans])
    return tp.to_request(day, text)


def test_meeras_day_as_nova_pro_misread_it():
    _, plans, warnings = run([
        {"activity": "Morning walk", "kind": "exercise", "usual_start": "07:00", "duration_min": 45, "people": ["Papa"]},
        {"activity": "Cricket", "kind": "sport", "usual_start": "18:30", "duration_min": 90, "people": ["Aarav"],
         "note": "School from 8 AM to 2 PM"},
        {"activity": "Scooter ride home", "kind": "commute", "usual_start": "09:00", "duration_min": 40, "people": ["Me"]},
    ])
    cricket = next(p for p in plans if p["activity"] == "Cricket")
    assert cricket["usual_start"] == "06:30"
    assert not any("6:30 PM" in w for w in warnings)
    commute = plans[2]
    assert commute["activity"] == "Bike ride to office"


def test_real_evening_cricket_stays_evening():
    text = "Aarav has cricket at 6:30 in the evening. School is from 8 to 2."
    _, plans, _ = run([{"activity": "Cricket", "kind": "sport", "usual_start": "18:30", "duration_min": 90, "people": ["Aarav"]}], text)
    assert plans[0]["usual_start"] == "18:30"


def test_evening_after_school_stays_evening():
    text = "Aarav has school from 8 to 2 and football at 5."
    _, plans, _ = run([{"activity": "Football", "kind": "sport", "usual_start": "17:00", "duration_min": 90, "people": ["Aarav"]}], text)
    assert plans[0]["usual_start"] == "17:00"


def test_own_vehicle_and_place_kept():
    assert tp._own_words("Scooter ride home", "I ride my bike to office at 9").lower() == "bike ride to office"
    assert tp._own_words("Scooter ride home", "I ride my scooter home at 6") == "Scooter ride home"
    assert tp._own_words("Car ride to office", "I drive to office at 9") == "Car ride to office"
