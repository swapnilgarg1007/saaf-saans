"""The family's morning email: everyone's plans for the day, sent to every member.

Amazon SNS sends it. Each person first gets one email from AWS asking them to confirm, so nobody is signed up by
someone else, and every email has an unsubscribe link. The plan comes from the fixed rules, not the AI.
Families live in the same table as shared plans, under "family#<id>", and are deleted after 60 days.
"""
import hashlib
import json
import os
import re
import time
import uuid
from datetime import datetime, timedelta, timezone

IST = timezone(timedelta(hours=5, minutes=30))
KEEP_DAYS = 60
MAX_EMAILS = 6
NEW_PER_DAY = 200   # confirmation emails for the whole app, so nobody can use it to flood inboxes
SENDS_PER_DAY = 3   # the "send it now" button, per family
EMAIL = re.compile(r"^[^@\s,;<>\"']{1,64}@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$")
ID = re.compile(r"^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$")


def _table():
    import boto3
    return boto3.resource("dynamodb").Table(os.environ["TABLE_NAME"])


def _sns():
    import boto3
    return boto3.client("sns", region_name=os.environ.get("AWS_REGION") or "ap-southeast-2")


def ready() -> bool:
    return bool(os.environ.get("TABLE_NAME") and os.environ.get("MORNING_TOPIC"))


def _to(family_id: str, email: str) -> str:
    """A label for one inbox in one family, so a message reaches only that person, and no other family can write to them."""
    return hashlib.sha256(f"{family_id}:{email}".encode()).hexdigest()[:32]


def clean_emails(value) -> list[str] | None:
    """Lower-case, without repeats. None if any of them isn't an email address."""
    if not isinstance(value, list) or not 1 <= len(value) <= MAX_EMAILS:
        return None
    out = [e.strip().lower() if isinstance(e, str) else "" for e in value]
    return list(dict.fromkeys(out)) if all(len(e) <= 120 and EMAIL.match(e) for e in out) else None


def _count(table, key: str, n: int) -> int:
    got = table.update_item(Key={"plan_id": key}, UpdateExpression="ADD used :n SET expires_at = :e",
                            ExpressionAttributeValues={":n": n, ":e": int(time.time()) + 2 * 86400}, ReturnValues="UPDATED_NEW")
    return int(got["Attributes"]["used"])


def join(request: dict, emails: list[str], family_id: str | None = None) -> dict:
    """Save the family and ask each new inbox to confirm. Returns {"family_id", "emails", "left_out"} or {"error"}."""
    table = _table()
    old = _load(table, family_id)
    known = json.loads(old["emails"]) if old else []
    new = [e for e in emails if e not in known]
    if new and _count(table, f"mail#{datetime.now(IST):%Y-%m-%d}", len(new)) > NEW_PER_DAY:
        return {"error": "Too many new emails today. Please try again tomorrow."}
    if not (isinstance(family_id, str) and ID.match(family_id)):  # the same id again after stopping is fine
        family_id = str(uuid.uuid4())
    arns = json.loads(old["arns"]) if old else {}
    sns = _sns()
    left_out = []
    for email in emails:  # asking again sends a fresh link to anyone who hasn't confirmed yet
        try:
            arns[email] = sns.subscribe(TopicArn=os.environ["MORNING_TOPIC"], Protocol="email", Endpoint=email, ReturnSubscriptionArn=True,
                                        Attributes={"FilterPolicy": json.dumps({"to": [_to(family_id, email)]})})["SubscriptionArn"]
        except sns.exceptions.InvalidParameterException:  # this inbox already belongs to another family
            left_out.append(email)
    emails = [e for e in emails if e not in left_out]
    if not emails:
        return {"error": "Couldn't add that address. If it already gets a morning plan from us, unsubscribe from that one first."}
    for gone in set(arns) - set(emails):
        _unsubscribe(sns, arns.pop(gone))
    saved = {k: request[k] for k in ("people", "plans", "location")}
    table.put_item(Item={"plan_id": f"family#{family_id}", "created_at": int(time.time()), "expires_at": int(time.time()) + KEEP_DAYS * 86400,
                         "request": json.dumps(saved, ensure_ascii=False), "emails": json.dumps(emails), "arns": json.dumps(arns),
                         "sent_on": old.get("sent_on", "") if old else ""})
    return {"family_id": family_id, "emails": emails, "left_out": left_out}


def _unsubscribe(sns, arn: str) -> None:
    try:
        sns.unsubscribe(SubscriptionArn=arn)
    except Exception as e:  # one that was never confirmed can't be removed; AWS drops it after two days
        print(f"unsubscribe: {type(e).__name__}")


def _load(table, family_id) -> dict | None:
    if not isinstance(family_id, str) or not ID.match(family_id):
        return None
    item = table.get_item(Key={"plan_id": f"family#{family_id}"}).get("Item")
    return item if item and int(item.get("expires_at", 0)) > time.time() else None


def stop(family_id) -> bool:
    table = _table()
    item = _load(table, family_id)
    if not item:
        return False
    sns = _sns()
    for arn in json.loads(item["arns"]).values():
        _unsubscribe(sns, arn)
    table.delete_item(Key={"plan_id": item["plan_id"]})
    return True


def status(family_id) -> list[dict] | None:
    """Who has tapped Confirm, for the list on the results page. None if this family isn't saved any more."""
    item = _load(_table(), family_id)
    if not item:
        return None
    sns, arns, out = _sns(), json.loads(item["arns"]), []
    for email in json.loads(item["emails"]):
        try:
            got = sns.get_subscription_attributes(SubscriptionArn=arns[email])["Attributes"]
            state = "waiting" if got.get("PendingConfirmation") == "true" else "on"
        except sns.exceptions.NotFoundException:  # they used the unsubscribe link, or never confirmed and AWS dropped it
            state = "off"
        out.append({"email": email, "state": state})
    return out


def _join_names(names: list[str]) -> str:
    return names[0] if len(names) == 1 else ", ".join(names[:-1]) + " and " + names[-1]


def compose(result: dict, people: list[dict], link: str | None) -> tuple[str, str]:
    """(subject, text) for the whole family. Fixed wording, with every number from the plan."""
    from answers import clock
    from planner import whole
    day = datetime.strptime(result["date"], "%Y-%m-%d")
    when = f"{day:%A}, {day.day} {day:%B}"
    out = ["Good morning!", "", f"Here is the day for {_join_names([p['name'] for p in people])}, {result['location'].get('name') or 'near you'}."]
    best = min(result["timeline"][2:7] or result["timeline"], key=lambda b: b["pm2_5"])
    out += [f"The cleanest air is from {clock(best['start'])} to {clock(best['end'])}, with PM2.5 about {whole(best['pm2_5'])}.", ""]
    for p in result["plans"]:
        if "error" in p:
            continue
        out.append(f"{p['activity']} ({_join_names(p['people'])})")
        pm = whole(p["avg_pm2_5"])
        if p["status"] == "indoor_swap":
            out += [f"Indoors today. The cleanest outdoor time is still about {pm}, above the limit of {p['limit']}.", ""]
            continue
        line = f"{clock(p['suggested_start'])} to {clock(p['suggested_end'])}"
        if p.get("original_start") and p["original_start"] != p["suggested_start"]:
            line += f", usually {clock(p['original_start'])}"
        out += [f"{line}. PM2.5 about {pm}.{' Wear an N95.' if p.get('mask_advised') else ''}", ""]
    if link:
        out += [f"Read it in Hindi or listen to it: {link}", ""]
    out += [result["disclaimer"]]
    return f"Your family's day, {when}", "\n".join(out)


def send(item: dict, make_plan, save, today: str) -> int:
    """Email one family. make_plan(request) -> result, save(request, result) -> share id or None."""
    request = {**json.loads(item["request"]), "date": today, "replay": False}
    result = make_plan(request)
    if all("error" in p for p in result["plans"]):
        return 0
    share, site = save(request, result), os.environ.get("SITE_URL", "").rstrip("/")
    subject, text = compose(result, request["people"], f"{site}/?plan={share}" if share and site else None)
    sns, sent, family_id = _sns(), 0, item["plan_id"].split("#")[1]
    for email in json.loads(item["emails"]):
        sns.publish(TopicArn=os.environ["MORNING_TOPIC"], Subject=subject, Message=text,
                    MessageAttributes={"to": {"DataType": "String", "StringValue": _to(family_id, email)}})
        sent += 1
    return sent


def send_now(family_id, make_plan, save) -> str | None:
    """The button on the results page. Returns an error message, or None when it went out."""
    table = _table()
    item = _load(table, family_id)
    if not item:
        return "This family isn't saved any more. Turn the morning email on again."
    today = f"{datetime.now(IST):%Y-%m-%d}"
    if _count(table, f"now#{family_id}#{today}", 1) > SENDS_PER_DAY:
        return f"That's {SENDS_PER_DAY} for today. The next one comes tomorrow morning."
    return None if send(item, make_plan, save, today) else "Every plan's time has passed for today. The next one comes tomorrow morning."


def send_all(make_plan, save) -> dict:
    """Run by Amazon EventBridge every morning. Safe to run twice: each family is marked once it has been sent."""
    from boto3.dynamodb.conditions import Attr
    table, today = _table(), f"{datetime.now(IST):%Y-%m-%d}"
    done, failed, start = 0, 0, {}
    while True:
        page = table.scan(FilterExpression=Attr("plan_id").begins_with("family#"), **start)
        for item in page.get("Items", []):
            if item.get("sent_on") == today or int(item.get("expires_at", 0)) < time.time():
                continue
            try:
                send(item, make_plan, save, today)
                table.update_item(Key={"plan_id": item["plan_id"]}, UpdateExpression="SET sent_on = :d", ExpressionAttributeValues={":d": today})
                done += 1
            except Exception as e:  # one family's problem must not stop the others
                failed += 1
                print(json.dumps({"event": "morning_failed", "error": repr(e)[:200]}))
        if "LastEvaluatedKey" not in page:
            break
        start = {"ExclusiveStartKey": page["LastEvaluatedKey"]}
    print(json.dumps({"event": "morning", "families": done, "failed": failed}))
    if failed:
        raise RuntimeError(f"{failed} families not sent")  # EventBridge tries again, and only those are left
    return {"families": done}
