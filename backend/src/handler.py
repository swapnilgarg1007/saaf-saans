"""AWS Lambda entry point (API Gateway HTTP API, payload v2).

Routes:
  POST /plan  body = plan request (see README)        -> planned day
  POST /ask   body = {"request": ..., "plans": [...], "question": "..."} -> answer
  POST /share body = {"request": ..., "result": ..., "token": "...", "sender": "Meera"} -> share id
"""

import hashlib
import hmac
import json
import os
import secrets
import re
import time
import uuid
from datetime import datetime, timedelta, timezone

from agent import answer_question, fallback_decisions, plan_with_agent
from forecast import ForecastUnavailable, get_hourly
from planner import plan_day
from rules import PERSON_TYPES

IST = timezone(timedelta(hours=5, minutes=30))
USE_AGENT = os.environ.get("USE_AGENT", "true").lower() == "true"
TABLE_NAME = os.environ.get("TABLE_NAME")
RETENTION_DAYS = 7  # saved plans include names and health tags, so they expire automatically
DISCLAIMER = "Guidance based on a model forecast, not medical advice."
CORS = {
    # API Gateway sends the real CORS headers; this one is for local_server.py.
    "Access-Control-Allow-Origin": os.environ.get("ALLOWED_ORIGIN", "*").split(",")[0],
    "Access-Control-Allow-Headers": "content-type",
    "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
}


def _response(status: int, body: dict) -> dict:
    return {"statusCode": status, "headers": {"content-type": "application/json", **CORS},
            "body": json.dumps(body, ensure_ascii=False)}


TIME_RE = re.compile(r"^([01]\d|2[0-3]):[0-5]\d$")
WINDOW_RE = re.compile(r"^(([01]\d|2[0-3]):[0-5]\d|24:00)$")  # a window may end at midnight
FORECAST_DOWN = ("The air-quality forecast isn't available right now, so there's no plan to show. "
                 "Please try again in a few minutes.")
MAX_ITEMS = 10  # keeps one request to one small model call
MAX_NAME, MAX_ACTIVITY, MAX_NOTE = 40, 80, 300  # a little above the form's limits
PLAN_KINDS = {"sport", "exercise", "commute", "other"}
DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")


def _is_time(value) -> bool:
    return isinstance(value, str) and bool(TIME_RE.match(value))


def _minutes(hhmm: str) -> int:
    h, m = hhmm.split(":")
    return int(h) * 60 + int(m)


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
        if not isinstance(person, dict) or not all(isinstance(person.get(k), str) and person[k].strip() for k in ("id", "name", "type")):
            return "Each person needs an id, a name and a type."
        if person["type"] not in PERSON_TYPES:
            return f"Unknown person type: {person['type']}."
        if len(person["name"]) > MAX_NAME:
            return f"Keep names under {MAX_NAME} characters."
    person_ids = [person["id"] for person in req["people"]]
    if len(set(person_ids)) != len(person_ids):
        return "Each person needs a different id."
    plan_ids = []
    for p in req["plans"]:
        if not isinstance(p, dict):
            return "Each plan must be an object."
        if not isinstance(p.get("id"), str) or not p["id"].strip() or not p.get("usual_start"):
            return "Each plan needs an id and a usual_start like 07:00."
        plan_ids.append(p["id"])
        if not _is_time(p["usual_start"]):
            return "Plan start times must look like 07:00."
        if len(str(p.get("activity") or "")) > MAX_ACTIVITY or len(str(p.get("note") or "")) > MAX_NOTE:
            return f"Keep activity names under {MAX_ACTIVITY} characters and notes under {MAX_NOTE}."
        if not isinstance(p.get("activity", ""), str) or not isinstance(p.get("note", "") or "", str):
            return "Activity and note must be text."
        if p.get("kind", "other") not in PLAN_KINDS:
            return "Plan kind must be sport, exercise, commute or other."
        going = p.get("people")
        if not isinstance(going, list) or not going:
            return "Each plan needs at least one person going."
        if any(not isinstance(pid, str) or pid not in person_ids for pid in going):
            return "A plan lists someone who isn't in the family."
        duration = p.get("duration_min", 60)
        if not _is_number(duration) or not 5 <= duration <= 720:
            return "Plan duration must be between 5 and 720 minutes."
        window = p.get("window") or {}
        if not isinstance(window, dict) or not all(isinstance(v, str) and WINDOW_RE.match(v) for v in window.values()):
            return "Plan windows need times like 06:00 and 18:00."
        if window.get("earliest") and window.get("latest"):
            span = _minutes(window["latest"]) - _minutes(window["earliest"])
            if span < duration:
                return "A plan's window must start before it ends and be long enough for the plan."
    if len(set(plan_ids)) != len(plan_ids):
        return "Each plan needs a different id."
    if req.get("replay") is not None and not isinstance(req["replay"], bool):
        return "replay must be true or false."
    loc = req.get("location") or {}
    if not isinstance(loc, dict) or not _is_number(loc.get("lat")) or not _is_number(loc.get("lon")):
        return "Location needs lat and lon."
    if not (-90 <= loc["lat"] <= 90 and -180 <= loc["lon"] <= 180):
        return "Location lat and lon are out of range."
    if loc.get("name") is not None and not (isinstance(loc["name"], str) and len(loc["name"]) <= 80):
        return "Location name must be text under 80 characters."
    if req.get("date") is not None and not (isinstance(req["date"], str) and DATE_RE.match(req["date"])):
        return "Date must look like 2026-12-19."
    return None


def _not_before(date: str, replay: bool) -> int:
    """For today, skip start times that have passed (rounded up to the next 15 minutes)."""
    now = datetime.now(IST)
    if replay or date != now.strftime("%Y-%m-%d"):
        return 0
    minutes = now.hour * 60 + now.minute
    return min(-(-minutes // 15) * 15, 24 * 60)


def _prepare(req: dict):
    loc = req["location"]
    date = req.get("date") or datetime.now(IST).strftime("%Y-%m-%d")
    hourly, used_date, source = get_hourly(float(loc["lat"]), float(loc["lon"]), date, bool(req.get("replay")))
    station = None
    if not req.get("replay") and "saved forecast" not in source:
        hourly, station = _station_adjust(float(loc["lat"]), float(loc["lon"]), used_date, hourly)
    planned = plan_day(req["people"], req["plans"], hourly, _not_before(used_date, bool(req.get("replay"))))
    planned["station"] = station
    return loc, hourly, used_date, source, planned


def _station_adjust(lat: float, lon: float, date: str, hourly: dict):
    """Nudge the model toward the nearest monitoring station's latest reading (see stations.py)."""
    import stations
    from forecast import fetch_raw, hourly_for_date
    reading = stations.nearest_reading(lat, lon)
    if not reading:
        return hourly, None
    try:
        at = datetime.fromisoformat(reading["measured_at"]).astimezone(IST)
        model = hourly_for_date(fetch_raw(lat, lon), at.strftime("%Y-%m-%d"))
        model_now = model.get(at.hour)
        if model_now is not None:  # 10:45 is most of the way to the 11:00 value
            model_now += (model.get(at.hour + 1, model_now) - model_now) * at.minute / 60
        return stations.adjust(hourly, date, model_now, reading)
    except Exception as e:
        print(f"station adjust failed: {e}")
        return hourly, None


# Plans are saved only when the person taps Share. /plan signs what it returned, and /share
# checks the signature, so nobody can save a plan the planner didn't make.
_SECRET = (os.environ.get("SHARE_SECRET") or secrets.token_hex(32)).encode()


def _plain(x):
    """The same value after a trip through the browser: JavaScript writes 41.0 as 41."""
    if isinstance(x, float) and x.is_integer():
        return int(x)
    if isinstance(x, dict):
        return {k: _plain(v) for k, v in x.items()}
    if isinstance(x, list):
        return [_plain(v) for v in x]
    return x


def _canonical(req: dict, result: dict) -> bytes:
    return json.dumps(_plain({"request": req, "result": result}), sort_keys=True, ensure_ascii=False, separators=(",", ":")).encode()


def share_token(req: dict, result: dict) -> str:
    return hmac.new(_SECRET, _canonical(req, result), hashlib.sha256).hexdigest()


def handle_share(body) -> dict:
    """POST /share {request, result, token}: save a plan the person chose to share, for 7 days."""
    if not isinstance(body, dict) or not isinstance(body.get("request"), dict) or not isinstance(body.get("result"), dict):
        return _response(400, {"error": "Send the plan to share."})
    result = {k: v for k, v in body["result"].items() if k not in ("share_token", "share_id")}
    token = body.get("token")
    if not isinstance(token, str) or not hmac.compare_digest(token, share_token(body["request"], result)):
        return _response(400, {"error": "This plan can't be shared. Plan your day again, then share it."})
    if len(_canonical(body["request"], result)) > 200_000:
        return _response(400, {"error": "This plan is too large to share."})
    sender = body.get("sender")
    if sender is not None and not (isinstance(sender, str) and len(sender.strip()) <= MAX_NAME):
        return _response(400, {"error": f"Keep your name under {MAX_NAME} characters."})
    request = body["request"]
    if sender and sender.strip():
        request, result = name_the_sender(request, result, " ".join(sender.split()))
    share_id = _save(request, result)
    if not share_id:
        return _response(503, {"error": "Couldn't make a share link right now. Try again in a minute."})
    return _response(200, {"share_id": share_id})


def name_the_sender(req: dict, result: dict, name: str) -> tuple[dict, dict]:
    """"Me" means nobody on Papa's phone, where "your bike ride" would read as his own.
    Put the sender's name in the copy that is shared."""
    import voice
    req, result = json.loads(json.dumps(req)), json.loads(json.dumps(result))
    mine = lambda n: isinstance(n, str) and n.strip().lower() == "me"
    for person in req.get("people", []):
        if mine(person.get("name")):
            person["name"] = name
    for p in result.get("plans", []):
        if not any(mine(n) for n in p.get("people") or []):
            continue
        p["people"] = [name if mine(n) else n for n in p["people"]]
        reason = re.sub(r"\b[Yy]our\b", lambda m: f"{name}'s", p.get("reason") or "")
        reason = re.sub(r"\byou's\b", lambda m: f"{name}'s", reason)
        if re.search(r"\byou\b", reason, re.I):  # "so you breathe less": the fixed wording reads better than a swap
            reason = voice.line_for(p, "en") if "error" not in p else reason
        p["reason"] = reason
        if "error" not in p:
            p["line_hi"] = voice.line_for(p, "hi")
    return req, result


def _save(req: dict, result: dict) -> str | None:
    """Keep the plan for 7 days so the family can open it from a share link. Returns its id."""
    if not TABLE_NAME:
        return None
    plan_id = str(uuid.uuid4())
    try:
        import boto3
        boto3.resource("dynamodb").Table(TABLE_NAME).put_item(Item={
            "plan_id": plan_id,
            "created_at": int(time.time()),
            "expires_at": int(time.time()) + RETENTION_DAYS * 86400,  # DynamoDB deletes it after this
            "request": json.dumps(req, ensure_ascii=False),
            "result": json.dumps(result, ensure_ascii=False),
        })
    except Exception as e:  # saving is optional; never fail the request
        print(f"save failed: {e}")
        return None
    return plan_id


UUID_RE = re.compile(r"^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$")
EXPIRED = "This shared plan has expired or doesn't exist. Shared plans are kept for 7 days."


def handle_shared(plan_id: str) -> dict:
    """GET /shared/{id}: a plan someone shared with their family."""
    if not UUID_RE.match(plan_id or ""):
        return _response(404, {"error": EXPIRED})
    if not TABLE_NAME:
        return _response(404, {"error": EXPIRED})
    try:
        import boto3
        item = boto3.resource("dynamodb").Table(TABLE_NAME).get_item(Key={"plan_id": plan_id}).get("Item")
    except Exception as e:
        print(f"shared read failed: {e}")
        return _response(503, {"error": "Couldn't open the shared plan right now. Try again in a minute."})
    # DynamoDB removes expired items within a day or two, so check the time ourselves too.
    if not item or int(item.get("expires_at", 0)) < time.time():
        return _response(404, {"error": EXPIRED})
    result = json.loads(item["result"])
    result["share_id"] = plan_id
    return _response(200, {"request": json.loads(item["request"]), "result": result,
                           "expires_at": int(item["expires_at"])})


def handle_warm() -> dict:
    """Load the heavy libraries now, so the next real request doesn't wait for them."""
    import boto3
    import strands  # noqa: F401
    from strands.models import BedrockModel  # noqa: F401
    import text_parser  # noqa: F401
    import voice  # noqa: F401
    try:  # creating the client loads its service model; skip quietly if there's no region (local runs)
        boto3.client("bedrock-runtime", region_name=os.environ.get("BEDROCK_REGION") or os.environ.get("AWS_REGION"))
    except Exception as e:
        print(f"warm: {e}")
    try:  # the app shows the walking map only when its key is there
        import routes
        has_map = bool(routes.map_style())
    except Exception as e:
        print(f"map key: {type(e).__name__}")
        has_map = False
    import family
    return _response(200, {"warm": True, "map": has_map, "mail": family.ready()})


def handle_plan(req: dict) -> dict:
    err = _validate(req)
    if err:
        return _response(400, {"error": err})
    try:
        loc, hourly, date, source, planned = _prepare(req)
    except ForecastUnavailable:
        return _response(503, {"error": FORECAST_DOWN, "code": "forecast_unavailable"})
    agent_used, agent_error = False, None
    if USE_AGENT and not req.get("no_agent"):
        try:
            plans, agent_used = plan_with_agent(planned, date, loc.get("name", "your area"))
        except Exception as e:
            agent_error = str(e)[:200]
            plans = fallback_decisions(planned)
    else:
        plans = fallback_decisions(planned)
    import voice
    for p in plans:  # the shared page can be shown in Hindi; these lines come from fixed templates
        if "error" not in p:
            p["line_hi"] = voice.line_for(p, "hi")
    result = {"date": date, "location": loc, "timeline": planned["timeline"], "plans": plans,
              "source": source, "disclaimer": DISCLAIMER, "agent_used": agent_used}
    if planned.get("station"):
        result["station"] = planned["station"]
    if agent_error:
        print(f"agent fallback: {agent_error}")
    if TABLE_NAME:  # nothing is stored until the person taps Share (POST /share)
        result["share_token"] = share_token(req, result)
    return _response(200, result)


def _true_sentences(answer: str, question: str, planned: dict, hourly: dict, plans: list[dict]) -> str:
    """Keep the AI's sentences that pass every check and drop the rest, so one "that's safe" doesn't
    cost the family the whole answer. Too little left means no answer."""
    from agent import _times_in, log_rejected
    from answers import SAFETY_CLAIM, hindi_times_are_real, numbers_are_real, plan_in_question
    about = plan_in_question(question, planned)
    allowed = {int(p["suggested_start"][:2]) * 60 + int(p["suggested_start"][3:]) for p in plans
               if p.get("suggested_start") and (about is None or p.get("id") == about["id"])}
    keep, dropped = [], []
    for s in re.split(r"(?<=[.!?।])\s+", answer):
        fine = (not SAFETY_CLAIM.search(s) and _times_in(s) <= allowed and numbers_are_real(s, planned, hourly)
                and hindi_times_are_real(s, question, allowed))
        # "However, ..." makes no sense once the sentence before it is gone.
        if fine and not (dropped and re.match(r"(?:however|but|so|also|instead|then|it|this|that)\b", s, re.I)):
            keep.append(s)
        else:
            dropped.append(s)
    if dropped:
        log_rejected("ask", "sentence makes a safety claim or has a time or number that isn't real", " ".join(dropped))
    out = " ".join(keep)
    return out if not dropped or len(out.split()) >= 5 else ""


def handle_ask(body) -> dict:
    if not isinstance(body, dict):
        return _response(400, {"error": "Body must be a JSON object."})
    req, question = body.get("request") or {}, body.get("question")
    question = question.strip() if isinstance(question, str) else ""
    err = _validate(req)
    if err or not question:
        return _response(400, {"error": err or "Ask a question."})
    try:
        _, hourly, used_date, _, planned = _prepare(req)
    except ForecastUnavailable:
        return _response(503, {"error": FORECAST_DOWN, "code": "forecast_unavailable"})
    from answers import SAFETY_CLAIM, hindi_times_are_real, numbers_are_real, plan_in_question, rules_answer
    plans = _clean_final_plans(body.get("plans"))
    # Questions about a time or the cleanest hour get an answer computed from the forecast,
    # so it always matches the plan. Anything else goes to the agent.
    answer = rules_answer(question[:500], planned, hourly, plans, _not_before(used_date, bool(req.get("replay"))))
    if not answer:
        try:
            answer = _true_sentences(answer_question(question[:500], planned, hourly, plans), question, planned, hourly, plans)
            # The agent may only mention times the plan actually suggests; anything else could be unsafe.
            from agent import _times_in
            about = plan_in_question(question, planned)  # a question about Papa can't be given Meera's time
            allowed = {int(p["suggested_start"][:2]) * 60 + int(p["suggested_start"][3:]) for p in plans
                       if isinstance(p, dict) and isinstance(p.get("suggested_start"), str)
                       and (about is None or p.get("id") == about["id"])}
            why = ("makes a safety claim" if SAFETY_CLAIM.search(answer)
                   else "time not in the plan" if not _times_in(answer) <= allowed
                   else "number not in the forecast" if not numbers_are_real(answer, planned, hourly)
                   else "Hindi time not in the plan" if not hindi_times_are_real(answer, question, allowed)
                   else None)
            if why:
                from agent import log_rejected
                log_rejected("ask", why, answer)
                answer = None
        except Exception as e:
            print(f"ask failed: {e}")
            answer = None
    if not answer:
        answer = ("I can only help with the times and air in this plan. Try asking about a time, like \"Can Papa go at 8?\", "
                      "or \"What's the cleanest hour?\". The plan above is still valid.")
    return _response(200, {"answer": answer})


FINAL_STATUSES = {"kept", "moved", "indoor_swap", "mask"}


def _clean_final_plans(plans) -> list[dict]:
    """The final plans the browser sends back with a question. Keep only well-formed ones."""
    out = []
    for p in plans if isinstance(plans, list) else []:
        if not isinstance(p, dict) or not isinstance(p.get("id"), str):
            continue
        clean = {"id": p["id"][:40]}
        if _is_time(p.get("suggested_start")):
            clean["suggested_start"] = p["suggested_start"]
        if _is_number(p.get("avg_pm2_5")) and 0 <= p["avg_pm2_5"] < 2000:
            clean["avg_pm2_5"] = float(p["avg_pm2_5"])
        if p.get("status") in FINAL_STATUSES:
            clean["status"] = p["status"]
        if isinstance(p.get("reason"), str):
            clean["reason"] = p["reason"][:300]
        for k in ("activity",):
            if isinstance(p.get(k), str):
                clean[k] = p[k][:MAX_ACTIVITY]
        if isinstance(p.get("people"), list):
            clean["people"] = [n[:MAX_NAME] for n in p["people"] if isinstance(n, str)][:MAX_ITEMS]
        out.append(clean)
    return out[:MAX_ITEMS]


def handle_parse(body) -> dict:
    """Plain words -> people and plans for the form. The family checks the form before planning."""
    from text_parser import MAX_TEXT, parse_text
    text = body.get("text") if isinstance(body, dict) else ""
    text = text.strip() if isinstance(text, str) else ""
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
    date = body.get("date") if isinstance(body.get("date"), str) and DATE_RE.match(body["date"]) else None
    text = voice.script(plans, person, lang, date)
    if not text:
        return _response(400, {"error": "No plans for that person."})
    try:
        audio, used = voice.synthesize(text, lang)
    except Exception as e:
        print(f"speak failed: {e}")
        return _response(200, {"text": text, "audio_base64": None, "content_type": None,
                               "error": "Voice isn't available right now, here's the text."})
    return _response(200, {"text": text, "audio_base64": audio, "content_type": "audio/mpeg", "voice": used})


def handle_listen(body) -> dict:
    """Signed URL so the browser can stream the microphone to Amazon Transcribe."""
    import listen
    lang = body.get("lang") if isinstance(body, dict) and body.get("lang") in listen.LANGUAGES else listen.AUTO
    try:
        url = listen.signed_url(lang)
    except Exception as e:
        print(f"listen failed: {e}")
        return _response(503, {"error": "Voice input isn't available right now. Please type instead."})
    return _response(200, {"url": url, "sample_rate": listen.SAMPLE_RATE,
                           "language": listen.LANGUAGES.get(lang, "en-IN or hi-IN"), "max_seconds": 60})


def handle_station(query: dict) -> dict:
    """The nearest government monitor's latest PM2.5, for the opening screen. Null when there isn't one."""
    import stations
    try:
        lat, lon = float(query.get("lat", "")), float(query.get("lon", ""))
    except ValueError:
        return _response(400, {"error": "Give lat and lon."})
    if not (-90 <= lat <= 90 and -180 <= lon <= 180):
        return _response(400, {"error": "Location lat and lon are out of range."})
    reading = stations.nearest_reading(lat, lon)
    if reading:
        reading = dict(reading, measured_local=datetime.fromisoformat(reading["measured_at"]).astimezone(IST).strftime("%H:%M"))
    return _response(200, {"station": reading})


def handle_route(body) -> dict:
    """A loop to walk or jog near the person, on an Amazon Location map. The location is not stored."""
    import routes
    err = routes.validate(body)
    if err:
        return _response(400, {"error": err})
    try:
        found = routes.suggest(float(body["lat"]), float(body["lon"]), body["mode"], int(body["minutes"]), body.get("slow") is True)
        return _response(200, {"routes": found, "style": routes.map_style()})
    except routes.NoRoute:
        return _response(404, {"error": "No walking route found near you. Try a different length."})
    except Exception as e:
        print(f"route failed: {type(e).__name__}")
        return _response(503, {"error": "Routes aren't available right now. Please try again in a minute."})


def _rules_plan(req: dict) -> dict:
    """A plan from the fixed rules alone, for the morning email."""
    import voice
    loc, _, date, source, planned = _prepare(req)
    plans = fallback_decisions(planned)
    for p in plans:
        if "error" not in p:
            p["line_hi"] = voice.line_for(p, "hi")
    return {"date": date, "location": loc, "timeline": planned["timeline"], "plans": plans,
            "source": source, "disclaimer": DISCLAIMER, "agent_used": False}


def handle_family(path: str, body) -> dict:
    """POST /family turns the morning email on (or updates it), /family/send sends
    today's now, /family/status says who has confirmed, and /family/stop ends it."""
    import family
    if not isinstance(body, dict):
        return _response(400, {"error": "Body must be a JSON object."})
    if not family.ready():
        return _response(503, {"error": "The morning email isn't set up yet."})
    try:
        if path.endswith("/stop"):
            family.stop(body.get("family_id"))
            return _response(200, {"stopped": True})
        if path.endswith("/status"):
            who = family.status(body.get("family_id"))
            return _response(404, {"error": "This family isn't saved any more."}) if who is None else _response(200, {"people": who})
        if path.endswith("/send"):
            err = family.send_now(body.get("family_id"), _rules_plan, _save)
            return _response(409 if err else 200, {"error": err} if err else {"sent": True})
        req = body.get("request") or {}
        err = _validate(req)
        emails = family.clean_emails(body.get("emails"))
        if err or not emails:
            return _response(400, {"error": err or f"Enter up to {family.MAX_EMAILS} email addresses, like papa@example.com."})
        got = family.join(req, emails, body.get("family_id"))
        return _response(409 if "error" in got else 200, got)
    except ForecastUnavailable:
        return _response(503, {"error": FORECAST_DOWN, "code": "forecast_unavailable"})
    except Exception as e:
        print(f"family failed: {type(e).__name__}")
        return _response(503, {"error": "The morning email isn't available right now. Please try again in a minute."})


def lambda_handler(event, context):
    if isinstance(event, dict) and event.get("morning"):  # the EventBridge schedule at 5:30 AM in India
        import family
        return family.send_all(_rules_plan, _save)  # an error here makes EventBridge try again
    try:
        return _route(event)
    except (TypeError, ValueError, KeyError, AttributeError, IndexError) as e:
        print(json.dumps({"event": "bad_request", "error": repr(e)[:300]}))
        return _response(400, {"error": "Couldn't read that request. Check the fields and try again."})
    except Exception as e:
        print(json.dumps({"event": "server_error", "error": repr(e)[:300]}))
        return _response(500, {"error": "Something went wrong. Please try again."})


def _route(event):
    if not isinstance(event, dict):
        raise TypeError("event must be an object")
    if event.get("warm"):  # the 5-minute EventBridge schedule
        return handle_warm()
    http = (event.get("requestContext") or {}).get("http") or {}
    method = http.get("method", event.get("httpMethod", "POST"))
    path = event.get("rawPath") or event.get("path") or "/plan"
    if method == "OPTIONS":
        return _response(200, {})
    if method == "GET":
        if path.endswith("/warm"):
            return handle_warm()
        if path.startswith("/shared/"):
            return handle_shared(path.rsplit("/", 1)[-1].lower())
        if path.endswith("/station"):
            return handle_station(event.get("queryStringParameters") or {})
        return _response(404, {"error": "Not found"})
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
    if path.endswith("/listen"):
        return handle_listen(body)
    if path.endswith("/plan"):
        return handle_plan(body)
    if path.endswith("/route"):
        return handle_route(body)
    if path.endswith("/share"):
        return handle_share(body)
    if path.endswith(("/family", "/family/send", "/family/status", "/family/stop")):
        return handle_family(path, body)
    return _response(404, {"error": "Not found"})
