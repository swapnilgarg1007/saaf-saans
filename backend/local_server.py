"""Serve the backend at http://localhost:8000 so the frontend can call it without a deploy.

  python local_server.py --no-agent    # fixed rules only, no AWS needed
  python local_server.py               # full agent on Bedrock (needs `aws configure`)

For local development only. On AWS, API Gateway calls handler.lambda_handler directly.
"""

import argparse
import os
import sys
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qsl, urlsplit

ap = argparse.ArgumentParser()
ap.add_argument("--no-agent", action="store_true", help="skip Bedrock, use rule-based reasons")
ap.add_argument("--port", type=int, default=8000)
args = ap.parse_args()

# handler.py reads these when it is imported.
os.environ["USE_AGENT"] = "false" if args.no_agent else "true"
os.environ.setdefault("BEDROCK_REGION", os.environ.get("AWS_REGION", "us-east-1"))
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "src"))

from handler import lambda_handler  # noqa: E402


class Handler(BaseHTTPRequestHandler):
    def _run(self):
        length = int(self.headers.get("content-length") or 0)
        event = {
            "rawPath": self.path.split("?")[0],
            "queryStringParameters": dict(parse_qsl(urlsplit(self.path).query)),
            "requestContext": {"http": {"method": self.command}},
            "body": self.rfile.read(length).decode("utf-8"),
        }
        resp = lambda_handler(event, None)
        payload = resp["body"].encode("utf-8")
        self.send_response(resp["statusCode"])
        for name, value in resp["headers"].items():
            self.send_header(name, value)
        self.send_header("content-length", str(len(payload)))
        self.end_headers()
        self.wfile.write(payload)

    do_GET = _run
    do_POST = _run
    do_OPTIONS = _run


if __name__ == "__main__":
    mode = "rules only" if args.no_agent else "agent on Bedrock"
    print(f"Saaf Saans backend ({mode}) on http://localhost:{args.port}  Ctrl+C to stop")
    try:
        ThreadingHTTPServer(("127.0.0.1", args.port), Handler).serve_forever()
    except KeyboardInterrupt:
        pass
