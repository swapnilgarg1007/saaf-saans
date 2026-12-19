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
    ap.add_argument("--parse", metavar="TEXT", help="fill the form from plain words, then plan it")
    ap.add_argument("--speak", metavar="NAME", help="save a Hindi voice briefing for NAME to briefing.mp3")
    args = ap.parse_args()

    with open(args.request, encoding="utf-8") as f:
        req = json.load(f)
    req["replay"] = not args.live
    req["no_agent"] = args.no_agent

    if args.parse:
        parsed = call("/parse", {"text": args.parse})
        print("Parsed from text:\n" + json.dumps(parsed, indent=2, ensure_ascii=False))
        if "error" in parsed or not parsed.get("plans"):
            return
        req["people"], req["plans"] = parsed["people"], parsed["plans"]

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

    if args.speak:
        import base64
        spoken = call("/speak", {"plans": result["plans"], "person": args.speak, "lang": "hi", "date": result.get("date")})
        print(f"\nVoice script: {spoken.get('text') or spoken}")
        if spoken.get("audio_base64"):
            with open("briefing.mp3", "wb") as f:
                f.write(base64.b64decode(spoken["audio_base64"]))
            print(f"Saved briefing.mp3 ({spoken.get('voice')}). Open it to listen.")
        elif spoken.get("error"):
            print(spoken["error"])


if __name__ == "__main__":
    main()
