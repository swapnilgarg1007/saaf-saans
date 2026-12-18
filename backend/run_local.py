"""Run the Saaf Saans backend on your laptop, no deploy needed.

Examples (from the backend folder):
  python run_local.py --no-agent              # rules only, saved forecast (works offline, no AWS)
  python run_local.py --live --no-agent       # rules only, live forecast
  python run_local.py --live                  # full agent on Bedrock (needs `aws configure`)
  python run_local.py --live --ask "Can Papa still go at 8?"
"""

import argparse
import json
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "src"))
os.environ.setdefault("BEDROCK_REGION", os.environ.get("AWS_REGION", "us-east-1"))

from handler import lambda_handler  # noqa: E402


def call(path: str, body: dict) -> dict:
    event = {"rawPath": path, "requestContext": {"http": {"method": "POST"}}, "body": json.dumps(body)}
    resp = lambda_handler(event, None)
    return json.loads(resp["body"])


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--request", default=os.path.join(os.path.dirname(__file__), "sample_request.json"))
    ap.add_argument("--live", action="store_true", help="use the live Open-Meteo forecast")
    ap.add_argument("--no-agent", action="store_true", help="skip Bedrock, use rule-based reasons")
    ap.add_argument("--ask", help="follow-up question after planning")
    ap.add_argument("--json", action="store_true", help="print the raw JSON response")
    args = ap.parse_args()

    with open(args.request, encoding="utf-8") as f:
        req = json.load(f)
    req["replay"] = not args.live
    req["no_agent"] = args.no_agent

    result = call("/plan", req)
    if args.json or "error" in result:
        print(json.dumps(result, indent=2, ensure_ascii=False))
        return

    print(f"\n{result['location'].get('name')} - {result['date']}   (agent used: {result['agent_used']})")
    print(f"Source: {result['source']}\n")
    print("Air quality, 3-hour blocks (PM2.5 µg/m³):")
    for b in result["timeline"]:
        bar = "#" * int(b["pm2_5"] // 5)
        print(f"  {b['start']}-{b['end']}  {b['pm2_5']:6.1f}  {b['category']:<12} {bar}")
    print("\nPlan:")
    for p in result["plans"]:
        if "error" in p:
            print(f"  {p['id']}: {p['error']}")
            continue
        print(f"  [{p['status']:<11}] {p['activity']} ({', '.join(p['people'])}): "
              f"{p['original_start']} -> {p['suggested_start']}  ~{p['avg_pm2_5']:.0f} µg/m³")
        print(f"      {p['reason']}   [{p['reason_source']}]")
    print(f"\n{result['disclaimer']}")

    if args.ask:
        answer = call("/ask", {"request": req, "plans": result["plans"], "question": args.ask})
        print(f"\nQ: {args.ask}\nA: {answer.get('answer', answer)}")


if __name__ == "__main__":
    main()
