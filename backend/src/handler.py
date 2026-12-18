"""AWS Lambda entry point (API Gateway HTTP API, payload v2).

Routes:
  POST /plan  body = plan request (see README)        -> planned day
  POST /ask   body = {"request": ..., "plans": [...], "question": "..."} -> answer
"""

import json
import os
import re
import time
import uuid
from datetime import datetime, timedelta, timezone

from agent import answer_question, fallback_decisions, plan_with_agent
from forecast import get_hourly
from planner import plan_day
from rules import PERSON_TYPES

IST = timezone(timedelta(hours=5, minutes=30))
USE_AGENT = os.environ.get("USE_AGENT", "true").lower() == "true"
TABLE_NAME = os.environ.get("TABLE_NAME")
DISCLAIMER = "Guidance based on a model forecast, not medical advice."
CORS = {
    "Access-Control-Allow-Origin": os.environ.get("ALLOWED_ORIGIN", "*"),
    "Access-Control-Allow-Headers": "content-type",
    "Access-Control-Allow-Methods": "POST,OPTIONS",
}


def _response(status: int, body: dict) -> dict:
    return {"statusCode": status, "headers": {"content-type": "application/json", **CORS},
            "body": json.dumps(body, ensure_ascii=False)}


TIME_RE = re.compile(r"^([01]\d|2[0-3]):[0-5]\d$")
MAX_ITEMS = 10  # keeps one request to one small model call


def _is_time(value) -> bool:
    return isinstance(value, str) and bool(TIME_RE.match(value))


def _is_number(value) -> bool:
    return isinstance(value, (int, float)) and not isinstance(value, bool)


def _validate(req) -> str | None:
    if not isinstance(req, dict):
        return "Body must be a JSON object."
    if not isinstance(req.get("people"), list) or not req["people"]:
        return "Add at least one person."
    if not isinstance(req.get("plans"), list) or not req["plans"]:
        return "Add at least one plan."
    if len(req["people"]) > MAX_ITEMS or len(req["plans"]) > MAX_ITEMS:
        return f"Use at most {MAX_ITEMS} people and {MAX_ITEMS} plans."
    for person in req["people"]:
        if not isinstance(person, dict) or not all(person.get(k) for k in ("id", "name", "type")):
            return "Each person needs an id, a name and a type."
        if person["type"] not in PERSON_TYPES:
            return f"Unknown person type: {person['type']}."
    for p in req["plans"]:
        if not isinstance(p, dict):
            return "Each plan must be an object."
        if not p.get("id") or not p.get("usual_start"):
            return "Each plan needs an id and a usual_start like 07:00."
        if not _is_time(p["usual_start"]):
            return "Plan start times must look like 07:00."
        duration = p.get("duration_min", 60)
        if not _is_number(duration) or not 5 <= duration <= 720:
            return "Plan duration must be between 5 and 720 minutes."
        window = p.get("window") or {}
        if not isinstance(window, dict) or not all(_is_time(v) for v in window.values()):
            return "Plan windows need times like 06:00 and 18:00."
    loc = req.get("location") or {}
    if not isinstance(loc, dict) or not _is_number(loc.get("lat")) or not _is_number(loc.get("lon")):
        return "Location needs lat and lon."
    return None


def _prepare(req: dict):
    loc = req["location"]
    date = req.get("date") or datetime.now(IST).strftime("%Y-%m-%d")
    hourly, used_date, source = get_hourly(float(loc["lat"]), float(loc["lon"]), date, bool(req.get("replay")))
    planned = plan_day(req["people"], req["plans"], hourly)
    return loc, hourly, used_date, source, planned


def _save(req: dict, result: dict) -> None:
    if not TABLE_NAME:
        return
    try:
        import boto3
        boto3.resource("dynamodb").Table(TABLE_NAME).put_item(Item={
            "plan_id": str(uuid.uuid4()),
            "created_at": int(time.time()),
            "request": json.dumps(req, ensure_ascii=False),
            "result": json.dumps(result, ensure_ascii=False),
        })
    except Exception as e:  # saving is optional; never fail the request
        print(f"save failed: {e}")


def handle_plan(req: dict) -> dict:
    err = _validate(req)
    if err:
        return _response(400, {"error": err})
    loc, hourly, date, source, planned = _prepare(req)
    agent_used, agent_error = False, None
    if USE_AGENT and not req.get("no_agent"):
        try:
            plans, agent_used = plan_with_agent(planned, date, loc.get("name", "your area"))
        except Exception as e:
            agent_error = str(e)[:200]
            plans = fallback_decisions(planned)
    else:
        plans = fallback_decisions(planned)
    result = {"date": date, "location": loc, "timeline": planned["timeline"], "plans": plans,
              "source": source, "disclaimer": DISCLAIMER, "agent_used": agent_used}
    if agent_error:
        print(f"agent fallback: {agent_error}")
    _save(req, result)
    return _response(200, result)


def handle_ask(body) -> dict:
    if not isinstance(body, dict):
        return _response(400, {"error": "Body must be a JSON object."})
    req, question = body.get("request") or {}, str(body.get("question") or "").strip()
    err = _validate(req)
    if err or not question:
        return _response(400, {"error": err or "Ask a question."})
    _, hourly, _, _, planned = _prepare(req)
    try:
        answer = answer_question(question[:500], planned, hourly, body.get("plans") or [])
    except Exception as e:
        print(f"ask failed: {e}")
        answer = "Sorry, I can't answer follow-up questions right now. The plan above is still valid."
    return _response(200, {"answer": answer})


def handle_parse(body) -> dict:
    """Plain words -> people and plans for the form. The family checks the form before planning."""
    from text_parser import MAX_TEXT, parse_text
    text = (body.get("text") or "").strip() if isinstance(body, dict) else ""
    if not text:
        return _response(400, {"error": "Describe your family's day in a sentence or two."})
    if len(text) > MAX_TEXT:
        return _response(400, {"error": f"Please keep it under {MAX_TEXT} characters."})
    try:
        result = parse_text(text)
    except Exception as e:
        print(f"parse failed: {e}")
        return _response(503, {"error": "Couldn't read that right now. Please use the form below."})
    return _response(200, result)


def handle_speak(body) -> dict:
    """Hindi or English voice briefing of the final plan, spoken by Amazon Polly."""
    import voice
    if not isinstance(body, dict):
        return _response(400, {"error": "Body must be a JSON object."})
    plans = body.get("plans")
    err = voice.validate(plans)
    if err:
        return _response(400, {"error": err})
    lang = body.get("lang") if body.get("lang") in ("hi", "en") else "hi"
    person = body.get("person") if isinstance(body.get("person"), str) else None
    text = voice.script(plans, person, lang)
    if not text:
        return _response(400, {"error": "No plans for that person."})
    try:
        audio, used = voice.synthesize(text, lang)
    except Exception as e:
        print(f"speak failed: {e}")
        return _response(200, {"text": text, "audio_base64": None, "content_type": None,
                               "error": "Voice isn't available right now, here's the text."})
    return _response(200, {"text": text, "audio_base64": audio, "content_type": "audio/mpeg", "voice": used})


def lambda_handler(event, context):
    http = (event.get("requestContext") or {}).get("http") or {}
    method = http.get("method", event.get("httpMethod", "POST"))
    path = event.get("rawPath") or event.get("path") or "/plan"
    if method == "OPTIONS":
        return _response(200, {})
    try:
        body = json.loads(event.get("body") or "{}")
    except json.JSONDecodeError:
        return _response(400, {"error": "Body must be JSON."})
    if path.endswith("/ask"):
        return handle_ask(body)
    if path.endswith("/parse"):
        return handle_parse(body)
    if path.endswith("/speak"):
        return handle_speak(body)
    if path.endswith("/plan"):
        return handle_plan(body)
    return _response(404, {"error": "Not found"})
