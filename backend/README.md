# Saaf Saans backend

A Python 3.12 Lambda behind an API Gateway HTTP API, deployed with the SAM CLI.

- `rules.py`: fixed CPCB PM2.5 categories and per-person limits (no AI).
- `forecast.py`: Open-Meteo (CAMS) forecast, plus a saved real Delhi forecast for demo replay.
- `planner.py`: scores every start time and picks up to 3 candidate times per plan.
- `agent.py`: a Strands agent on Amazon Nova Pro (Bedrock). It chooses among the candidates and writes one-line reasons. Every choice and number it writes is checked, and the code falls back to the rules if anything is wrong.
- `handler.py`: the Lambda routes: `POST /plan`, `POST /ask`, `POST /parse`, `POST /speak`, `POST /listen`, `POST /share`, `POST /route`, `GET /station`, `GET /shared/{id}` and `GET /warm`.
- `bedrock.py`: the Bedrock model settings: one call per answer, one quick retry, and a 14-second limit before the rules take over.
- `text_parser.py`: plain words to people and plans (Nova Pro), with every field checked.
- `voice.py`: the Hindi or English voice briefing. Fixed templates write the script, and Amazon Polly speaks it.

## Run it on your laptop (Windows PowerShell)

```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt pytest

python -m pytest -q tests            # 312 offline tests
python run_local.py --no-agent       # rules only, saved forecast: no AWS or internet needed
python run_local.py --live --no-agent
```

To let the frontend call the backend on your laptop:

```powershell
python local_server.py --no-agent    # http://localhost:8000
```

If `Activate.ps1` is blocked, run `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned` once.

Once your AWS account is active and `aws configure` works:

```powershell
python run_local.py --live                                   # full agent on Bedrock
python run_local.py --live --ask "Can Papa still go at 8?"   # follow-up chat
```

If you get a model or region error, set the model and region your project supports:

```powershell
$env:BEDROCK_REGION="us-east-1"; $env:MODEL_ID="amazon.nova-pro-v1:0"
```

## Deploy

```powershell
.\build_layer.ps1     # Linux packages for Lambda (needed on Windows)
sam build
sam deploy --guided      # stack name: saaf-saans, region: your project's region, accept the defaults
```

The `ApiUrl` output is what the frontend uses as `VITE_API_URL`. Test the deployed API:

```powershell
curl.exe -X POST "<ApiUrl>/plan" -H "content-type: application/json" --data "@sample_request.json"
```

## API

`POST /plan` takes the body in `sample_request.json`. Optional fields:

- `"replay": true` uses the saved forecast.
- `"no_agent": true` skips Bedrock.
- Each plan can have:
  - `kind`: `sport`, `exercise`, `commute` or `other`. Commutes get a mask suggestion instead of an indoor swap.
  - `note`: free text the agent takes into account, for example school hours.

The response looks like this:

```json
{
  "date": "2026-12-19", "location": {...},
  "timeline": [{"start": "12:00", "end": "15:00", "pm2_5": 49.1, "category": "Satisfactory", "color": "green"}],
  "plans": [{"id": "a2", "activity": "Morning walk", "people": ["Papa"],
             "original_start": "07:00", "suggested_start": "15:00", "suggested_end": "15:45",
             "status": "moved", "reason": "...", "original_avg_pm2_5": 91.7, "avg_pm2_5": 42.8, "category": "Satisfactory",
             "color": "green", "options": [...], "reason_source": "agent", "limit": 60,
             "mask_advised": false, "line_hi": "Papa, Morning walk सुबह 7 बजे की जगह दोपहर 3 बजे कीजिए। ..."}],
  "source": "...", "disclaimer": "...", "agent_used": true
}
```

The `status` field is one of `kept`, `moved`, `indoor_swap` or `mask`. When `status` is `indoor_swap`, `if_must` is the least bad time (`{"start", "end", "avg_pm2_5", "instead_of", "usual_start"}`), or `null` when even that is above 90. `reason_source` is `agent` when Nova Pro chose the time and wrote the reason, `rules` otherwise. `mask_advised` is true whenever PM2.5 at the chosen time is above 90. `line_hi` is the plan in Hindi, from the same fixed templates as the voice.

If the live forecast can't be fetched, `/plan` and `/ask` return HTTP 503 with `"code": "forecast_unavailable"`. The saved Delhi day is used only with `"replay": true`.

When the code rejects something Nova Pro wrote, it prints one JSON line to CloudWatch, for example `{"event": "ai_rejected", "plan": "a2", "why": "number not in the forecast", "text": "..."}`. Filter the log group on `ai_rejected` to see them all.

`POST /ask` takes `{"request": <same body as /plan>, "plans": <plans from the /plan response>, "question": "Can Papa go at 8?"}` and returns `{"answer": "..."}`.

`POST /parse` takes `{"text": "Papa has asthma and walks at 7. Aarav has cricket 6:30 till 8, school 8 to 2."}` (up to 1000 characters) and returns `{"people": [...], "plans": [...], "warnings": [...]}` in the same shape as the `/plan` request. Show it in the form so the family can check it before planning. If the model is unavailable, it returns HTTP 503 with a friendly `error`.

`POST /speak` takes `{"plans": <plans from the /plan response>, "person": "Papa", "lang": "hi"}`. `person` is optional (leave it out for the whole family), and `lang` is `hi` or `en`. It returns `{"text": "...", "audio_base64": "<mp3>", "content_type": "audio/mpeg", "voice": "Kajal (neural)"}`. If Polly is unavailable, `audio_base64` is `null` and `text` is still there to show.

`POST /plan` saves nothing. It returns a `share_token`, a signature of the plan.

`POST /share` takes `{"request": ..., "result": <the /plan response without share_token>, "token": <share_token>, "sender": "Meera"}`, saves the plan for 7 days and returns `{"share_id": "..."}`. `sender` is optional: it replaces "Me" in the saved copy. `GET /shared/{share_id}` returns `{"request": ..., "result": ..., "expires_at": <unix time>}` for 7 days, then HTTP 404 with an `error`. The app opens these as `?plan=<share_id>`.

`POST /listen` returns `{"url": "wss://...", "sample_rate": 16000, "max_seconds": 60}`: a signed Amazon Transcribe streaming URL, valid for 2 minutes, that recognises Indian English or Hindi. The browser streams the microphone to it directly.

`POST /route` takes `{"lat": 28.61, "lon": 77.21, "mode": "walk" | "jog", "minutes": 45, "slow": true}` and returns `{"routes": [{"name", "park", "line", "distance_m", "minutes", "main_road_pct"}], "style": <map style URL>}`: up to three loops, best first, from Amazon Location Service. The location is not stored or logged.

`GET /station?lat=28.61&lon=77.21` returns `{"station": {"name", "provider", "distance_km", "pm2_5", "measured_at", "measured_local"}}` for the nearest government monitor with a PM2.5 reading from the last 3 hours (through OpenAQ), or `{"station": null}`. It needs the `OpenAQKey` deploy parameter.

`GET /warm` loads the heavy libraries and returns `{"warm": true}`, plus whether the walking map and the morning email are set up. An EventBridge schedule sends `{"warm": true}` to the function every 5 minutes, and the page calls `/warm` when it opens.

Notes are read twice: the agent extracts busy times, and `planner.note_busy` reads common patterns like "school 8 to 2", "School 8 AM to 2", "7:30am-1:30", "school until 2 PM", "tuition 5 to 7 PM" or "office 9:30-6" with fixed rules. No plan starts during a busy time or less than 30 minutes after it ends, even when the agent is unavailable. Busy times also apply to the same person's other plans, and a trip home may start as soon as they end. "Free 3 to 5 pm", "after 5pm only", "before 9 am" and "only evenings" narrow the window instead.

Try them locally:

```powershell
python run_local.py --live --parse "Papa has asthma and walks at 7. Aarav has cricket 6:30 till 8, school 8 to 2. I cycle to office at 9."
python run_local.py --live --speak Papa      # saves briefing.mp3
```

## Data credit

Air-quality data: Open-Meteo.com, based on the Copernicus Atmosphere Monitoring Service (CAMS) forecast. Guidance only, not medical advice.

## Morning email

`POST /family` with `{"request": ..., "emails": [...]}` saves the family and asks each inbox to confirm (Amazon SNS). `/family/status` says who has confirmed, `/family/send` sends today's plan now (3 a day), and `/family/stop` ends it. A second function runs at 5:30 AM in India with `{"morning": true}` and emails every family. It uses the fixed rules only. New addresses are capped at 200 a day, and SNS allows 200 filtered subscribers on a topic by default.
