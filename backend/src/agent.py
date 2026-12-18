"""The Saaf Saans agent: Strands Agents SDK + Amazon Nova Lite on Bedrock.

The agent decides between the options the deterministic planner produced and
explains each decision in one line. Every choice and every number it writes is
checked against the planner's output. If anything fails, the app falls back to
the planner's default choice and a template reason, so it never breaks.
"""

import json
import os
import re
from typing import Literal

from pydantic import BaseModel, Field

from planner import avg_exposure, template_reason, to_hhmm, to_minutes
from rules import NON_SWAPPABLE_KINDS, category, verdict

MODEL_ID = os.environ.get("MODEL_ID", "amazon.nova-lite-v1:0")
REGION = os.environ.get("BEDROCK_REGION") or os.environ.get("AWS_REGION", "us-east-1")

PLAN_SYSTEM_PROMPT = """You are Saaf Saans, an assistant that plans a family's day around winter smog in India.
You get each plan with its people, an optional note from the family, and up to three candidate times
that were already scored with fixed air-quality rules (average PM2.5 in µg/m³, CPCB category, and a
verdict for the most sensitive person: good, ok or unsafe).

For every plan, decide:
- status: "kept" (usual time is fine), "moved" (pick a candidate time), "indoor_swap" (no outdoor time is
  safe, so do it indoors), or "mask" (only for commutes that can't move: go at the usual time with an N95).
- start: must be exactly the usual start or one of the candidate starts. Never invent a time.
- reason: ONE plain sentence under 30 words that a parent understands. Name the person. Use only numbers
  that appear in the data you were given (round PM2.5 to whole numbers). No medical claims.

Respect the family's notes (for example school hours) and avoid giving one person two plans at the
same time. Prefer the cleanest candidate unless a note or a clash rules it out. Never choose a candidate
whose verdict is "unsafe" for an outdoor activity; use indoor_swap instead."""

ASK_SYSTEM_PROMPT = """You are Saaf Saans. Answer the family's follow-up question about today's plan in
2-3 short sentences. Use the check_time tool to look up the air quality for any time you talk about.
Only use numbers returned by the tool or present in the plan. Give guidance, not medical advice."""


class Decision(BaseModel):
    id: str
    status: Literal["kept", "moved", "indoor_swap", "mask"]
    start: str = Field(description="HH:MM, the usual start or one of the candidate starts")
    reason: str


class DayDecisions(BaseModel):
    decisions: list[Decision]


def _model():
    from strands.models import BedrockModel
    return BedrockModel(model_id=MODEL_ID, region_name=REGION, temperature=0.2, max_tokens=1500)


def _agent_view(planned: dict) -> list[dict]:
    """Trim the planner output to what the model needs."""
    view = []
    for p in planned["plans"]:
        if "error" in p:
            continue
        view.append({
            "id": p["id"], "activity": p["activity"], "kind": p["kind"], "note": p["note"],
            "people": [f"{m['name']} ({m['label']})" for m in p["people"]],
            "duration_min": p["duration_min"],
            "usual": p["usual"], "candidates": p["options"],
            "rule_default": p["default"],
        })
    return view


def _allowed_numbers(p: dict) -> set[str]:
    nums = {"2", "5", "2.5", "95", "1", "0"}  # PM2.5, N95, "one"
    for o in [p.get("usual")] + p["options"]:
        if not o:
            continue
        nums.add(str(round(o["avg_pm2_5"])))
        for t in (o["start"], o["end"]):
            h, m = (int(x) for x in t.split(":"))
            nums.update({str(h), f"{h:02d}", str(h % 12 or 12), str(m), f"{m:02d}", t})
    d = p["default"]
    if d.get("drop_pct") is not None:
        nums.add(str(d["drop_pct"]))
    usual = p.get("usual")
    if usual:
        for o in p["options"]:
            if usual["avg_pm2_5"]:
                nums.add(str(round(100 * (usual["avg_pm2_5"] - o["avg_pm2_5"]) / usual["avg_pm2_5"])))
    nums.update({str(p["duration_min"]), str(p["limits"]["ideal"]), str(p["limits"]["limit"])})
    return nums


def _reason_is_grounded(reason: str, p: dict) -> bool:
    found = re.findall(r"\d+(?:\.\d+)?", reason)
    allowed = _allowed_numbers(p)
    return all(n in allowed or n.split(".")[0] in allowed for n in found) and len(reason) < 260


def _finalise(p: dict, status: str, start: str, reason: str, agent_used: bool) -> dict:
    opts = {o["start"]: o for o in p["options"]}
    if p.get("usual"):
        opts.setdefault(p["usual"]["start"], p["usual"])
    chosen = opts[start]
    return {
        "id": p["id"], "activity": p["activity"],
        "people": [m["name"] for m in p["people"]],
        "original_start": p["usual"]["start"] if p.get("usual") else None,
        "suggested_start": chosen["start"], "suggested_end": chosen["end"],
        "status": status, "reason": reason,
        "original_avg_pm2_5": p["usual"]["avg_pm2_5"] if p.get("usual") else None,
        "avg_pm2_5": chosen["avg_pm2_5"], "category": chosen["category"], "color": chosen["color"],
        "options": p["options"], "reason_source": "agent" if agent_used else "rules",
    }


def fallback_decisions(planned: dict) -> list[dict]:
    out = []
    for p in planned["plans"]:
        if "error" in p:
            out.append(p)
            continue
        d = p["default"]
        out.append(_finalise(p, d["status"], d["start"], template_reason(p, d["status"], d["start"]), False))
    return out


def _status_is_consistent(p: dict, status: str, start: str) -> bool:
    """The status must match the chosen time, and only commutes may use a mask."""
    usual_start = p["usual"]["start"] if p.get("usual") else None
    if status == "kept":
        return start == usual_start
    if status == "moved":
        return start != usual_start
    if status == "mask":
        return p["kind"] in NON_SWAPPABLE_KINDS and start == usual_start
    return True


def plan_with_agent(planned: dict, date: str, location_name: str) -> tuple[list[dict], bool]:
    """Returns (final plans, whether the agent was used)."""
    from strands import Agent

    view = _agent_view(planned)
    if not view:
        return fallback_decisions(planned), False

    prompt = (f"Location: {location_name}. Date: {date}.\n"
              f"Air-quality timeline (3-hour blocks): {json.dumps(planned['timeline'])}\n"
              f"Plans: {json.dumps(view, ensure_ascii=False)}\n"
              "Return one decision per plan id.")
    agent = Agent(model=_model(), system_prompt=PLAN_SYSTEM_PROMPT, callback_handler=None)
    result = agent(prompt, structured_output_model=DayDecisions)
    decisions = {d.id: d for d in result.structured_output.decisions}

    out = []
    for p in planned["plans"]:
        if "error" in p:
            out.append(p)
            continue
        d = decisions.get(p["id"])
        valid_starts = {o["start"] for o in p["options"]} | ({p["usual"]["start"]} if p.get("usual") else set())
        default = p["default"]
        if not d or d.start not in valid_starts or not _status_is_consistent(p, d.status, d.start):
            out.append(_finalise(p, default["status"], default["start"],
                                 template_reason(p, default["status"], default["start"]), False))
            continue
        chosen = next((o for o in p["options"] if o["start"] == d.start), p.get("usual"))
        status = d.status
        # Safety net: never send someone outdoors into air the rules call unsafe.
        if status in ("kept", "moved") and chosen and chosen["verdict"] == "unsafe":
            status, start = default["status"], default["start"]
            out.append(_finalise(p, status, start, template_reason(p, status, start), False))
            continue
        reason, from_agent = d.reason.strip(), True
        if not _reason_is_grounded(reason, p):
            reason, from_agent = template_reason(p, status, d.start), False
        out.append(_finalise(p, status, d.start, reason, from_agent))
    return out, True


def answer_question(question: str, planned: dict, hourly: dict[int, float], final_plans: list[dict]) -> str:
    """Follow-up chat, e.g. 'Can Papa still go at 8?'. The agent looks up times with a tool."""
    from strands import Agent, tool

    plans_by_id = {p["id"]: p for p in planned["plans"] if "error" not in p}

    @tool
    def check_time(plan_id: str, start: str) -> dict:
        """Look up average PM2.5, CPCB category and safety verdict if a plan started at a given time.

        Args:
            plan_id: id of the plan, for example "a2"
            start: start time as HH:MM in 24-hour format, for example "08:00"
        """
        p = plans_by_id.get(plan_id)
        if not p:
            return {"error": f"Unknown plan id {plan_id}"}
        try:
            start_min = to_minutes(start)
        except Exception:
            return {"error": "Use HH:MM"}
        pm = avg_exposure(hourly, start_min, p["duration_min"])
        if pm is None:
            return {"error": "No forecast for that time"}
        return {"plan": p["activity"], "start": to_hhmm(start_min), "avg_pm2_5": pm,
                **category(pm), "verdict_for_most_sensitive_person": verdict(pm, p["limits"])}

    summary = [{"id": p["id"], "activity": p["activity"], "people": p["people"],
                "suggested_start": p.get("suggested_start"), "status": p.get("status")} for p in final_plans]
    agent = Agent(model=_model(), system_prompt=ASK_SYSTEM_PROMPT, tools=[check_time], callback_handler=None)
    result = agent(f"Today's plan: {json.dumps(summary, ensure_ascii=False)}\n"
                   f"Timeline: {json.dumps(planned['timeline'])}\nQuestion: {question}")
    return str(result).strip()
