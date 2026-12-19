# Saaf Saans

**Your day, rescheduled around the smog.**

[![Tests](https://github.com/swapnilgarg1007/saaf-saans/actions/workflows/tests.yml/badge.svg)](https://github.com/swapnilgarg1007/saaf-saans/actions/workflows/tests.yml)

**Live app: https://main.d2lukrq7qaq2tq.amplifyapp.com**

**Demo video (2:32): YOUTUBE_LINK**

Built for Winter Hacks 2026 (WeMakeDevs × AWS) by team **Frostbyte**: Swapnil Garg and Sibayan Mitra.

![A day of Delhi smog drawn as a curve, with Papa's 7 AM walk moved to 3 PM](frontend/public/og.png)

## The problem

Every winter, cold, still air traps smog close to the ground across Delhi-NCR and North India. The worst hours are early morning. That's exactly when elders walk, children play sport and parents ride to work.

The air changes a lot within one day. On 19 December 2026 the forecast for Delhi was **PM2.5 91 µg/m³ at 7 AM and 41 at 3 PM**: less than half. Moving a walk by a few hours means breathing much cleaner air. Air-quality apps show the current number, though, and most families can't turn an hourly forecast into a plan. The people who need cleaner air most, children, elders and anyone with asthma or a heart condition, get the least help.

## What Saaf Saans does

- **Plans the family's day.** Add each outdoor plan and who's going. Saaf Saans moves each plan to the cleanest time that still fits, and explains why in one line, for example *"Move Papa's walk from 7 AM to 3 PM, when PM2.5 falls from about 91 to 41."*
- **Reads plain words, typed or spoken.** *"Papa has asthma and walks at 7. Aarav has cricket 6:30 till 8, then school from 8 to 2."* fills in the whole form for the family to check. Tap **Speak** to say it in English or Hindi: Amazon Transcribe writes it down live as you talk.
- **Shows the smog avoided.** For example "200 → 94 µg/m³·h": the PM2.5 level times the hours outdoors, before and after the moves, with each person's percentage.
- **Checks the forecast against real monitors.** The 45 km model is compared with the nearest CPCB station's latest PM2.5 (through OpenAQ), and if the station reads higher, the next few hours are raised to match. A lower reading never lowers the forecast, so one sensor can't make bad air look safe. The results page names the station.
- **Works around real life.** School and office hours in a note are kept free. If no hour is safe, it suggests doing the activity indoors, or wearing an N95 for a commute that can't move.
- **Speaks to the people at risk.** Amazon Polly reads each person's plan aloud in **Hindi** or English, with captions.
- **Shares on WhatsApp.** A link that works for 7 days lets Papa open the plan on his own phone and press "Play for Papa".
- **Answers follow-ups.** For example, "Can Papa still go at 8?" is answered from the same forecast.

### Try it

1. Open the [live app](https://main.d2lukrq7qaq2tq.amplifyapp.com).
2. Click **Try Meera's day**, then **Fill in the form**, then **Plan my day**.
3. Press **Play for Papa** to hear it in Hindi, and **Send on WhatsApp** to share it.

Add [`?demo`](https://main.d2lukrq7qaq2tq.amplifyapp.com/?demo) to the address to use one real Delhi forecast saved on 18 December 2026, with the same numbers as the video.

## How it works

```mermaid
flowchart LR
  B["Family's browser<br/>React on AWS Amplify"] -->|"/plan /parse /speak /ask<br/>/listen /shared/{id}"| G["Amazon API Gateway<br/>HTTP API, rate-limited"]
  B <-->|"microphone audio, live words<br/>(signed WebSocket from /listen)"| T["Amazon Transcribe<br/>streaming, en-IN / hi-IN"]
  G --> L["AWS Lambda<br/>Python 3.12"]
  L -->|"hourly PM2.5"| O[("Open-Meteo<br/>CAMS forecast")]
  L --> R["Fixed rules<br/>CPCB bands, busy times"]
  R -->|"up to 3 safe times per plan"| A["Strands agent<br/>Amazon Nova Lite on Bedrock"]
  A -->|"choice and reason"| C{"Code checks every<br/>time and number"}
  L -->|"Hindi or English speech"| P["Amazon Polly"]
  L <-->|"share links, 7-day expiry"| D[("Amazon DynamoDB")]
  E["Amazon EventBridge<br/>every 5 minutes"] -->|"keep warm"| L
```

1. **Read the forecast.** Hourly PM2.5 for the city from the Copernicus (CAMS) model, through Open-Meteo.
2. **Score every start time with fixed rules.** India's CPCB air-quality bands decide good, ok or unsafe, using the limit of the most sensitive person going: 30 / 90 µg/m³ for children and elders, 30 / 60 for asthma or heart conditions, 60 / 120 for healthy adults. Busy times written in a note are kept free.
3. **Choose and explain.** A [Strands Agents](https://strandsagents.com) agent running Amazon Nova Lite picks one of the safe times for each plan, respects notes, and writes the reason.
4. **Check.** Code verifies the agent's output before anyone sees it (see below).
5. **Speak and share.** Polly turns a fixed-template script into speech. DynamoDB keeps a shared plan for 7 days.

## Built on AWS

| Service | What it does in Saaf Saans |
|---|---|
| **Amazon Bedrock** (Amazon Nova Lite) | Chooses between the safe times, reads notes like school hours, writes the reasons, turns plain words into plans, answers follow-up questions |
| **Strands Agents** (AWS open source) | The agent framework: structured output for plans and a `check_time` tool for follow-up questions |
| **Amazon Polly** | Hindi and English voice briefings (Kajal neural voice, Aditi as fallback) |
| **Amazon Transcribe** (streaming) | Voice input in Indian English or Hindi: the browser streams the microphone over a short-lived WebSocket URL signed by the Lambda, and words appear as you speak |
| **AWS Lambda** | Runs the whole backend: forecast, rules, agent, voice, sharing |
| **Amazon API Gateway** (HTTP API) | Public API with CORS and rate limits that protect the Bedrock budget |
| **Amazon DynamoDB** | Stores shared plans, deleted automatically after 7 days (TTL) |
| **Amazon EventBridge** | Warms the Lambda every 5 minutes, so the first request is fast |
| **AWS Amplify Hosting** | Builds and hosts the React app from GitHub on every push |
| **AWS SAM** (AWS open source) | Infrastructure as code: `backend/template.yaml` |

## Keeping the AI honest

Air quality is health information, so the AI never makes up a number or a time:

- **Fixed rules first.** Every candidate time is scored by plain Python (`backend/src/rules.py`, `planner.py`) before the model sees it.
- **The model only chooses.** It can pick the usual time or one of up to three scored times. Anything else is rejected.
- **Every number is checked.** Each PM2.5 value, percentage and clock time in a reason must come from the data. Otherwise a rule-written reason replaces it.
- **No unsafe advice.** The agent can't send anyone out at a time the rules call unsafe for the most sensitive person.
- **Busy times are enforced twice.** Both the agent and the fixed rules read notes like "school 8 to 2". The code makes sure no activity starts during school or within 30 minutes of it ending.
- **It still works without the AI.** If Bedrock is slow or unavailable, the app returns a rules-only plan instead of an error.
- **The voice can't drift.** The spoken script comes from fixed templates, not the model.

Each of these has a test. There are 89 backend tests in `backend/tests` and frontend tests in `frontend/tests`, and they run on every push.

## Privacy and cost

- No accounts and no login. Names can be nicknames.
- Plans, names and health tags are stored only so a share link works, and **DynamoDB deletes them after 7 days**.
- The API is rate-limited (5 requests per second, bursts of 10), so nobody can run up the Bedrock bill.
- At demo scale it costs a few cents a day.

## Limitations

- The forecast is a global model (about 45 km grid, 3-hourly steps). It's good at *when* the air is cleanest in a day, and can be off on the exact value. Readings from CPCB monitoring stations can differ.
- It covers India only, because times are planned in India time.
- It's guidance based on a model forecast, not medical advice.

## Run it yourself

**Frontend only, with saved data (no AWS):**

```powershell
cd frontend
npm ci
npm run dev          # http://localhost:5173
```

**Backend and frontend together.** In the first terminal:

```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt pytest
python local_server.py --no-agent    # rules only; drop --no-agent to use Bedrock (needs AWS credentials)
```

In the second terminal:

```powershell
cd frontend
Set-Content .env.local "VITE_API_URL=http://localhost:8000"
npm run dev
```

**Tests:**

```powershell
cd backend;  python -m pytest -q tests
cd ..\frontend;  npm test;  npm run build
```

## Deploy

1. Deploy the backend from the `backend` folder:
   ```powershell
   .\build_layer.ps1   # Linux packages for Lambda (needed when deploying from Windows)
   sam build
   sam deploy --guided --region ap-southeast-2
   ```
2. Frontend: create an Amplify app from this repo, tick **monorepo**, set the app root to `frontend`, and set `VITE_API_URL` to the `ApiUrl` output.
3. Lock the API to your site:
   ```powershell
   sam deploy --parameter-overrides "AllowedOrigin='https://<your-app>.amplifyapp.com,http://localhost:5173'"
   ```

`backend/README.md` documents the API.

## Repository

```
backend/    Python Lambda: rules, planner, Strands agent, voice, sharing (SAM template, tests)
frontend/   React + Vite app hosted on Amplify (tests in frontend/tests)
docs/       Notes for the team
```

## Team Frostbyte

- Swapnil Garg
- Sibayan Mitra

## Credits

- Air-quality data: [Open-Meteo.com](https://open-meteo.com/), from the [Copernicus Atmosphere Monitoring Service (CAMS)](https://atmosphere.copernicus.eu/).
- Station readings: [OpenAQ](https://openaq.org/), from CPCB and other government monitors.
- Typeface: Anek Latin by Ek Type, SIL Open Font License.
- Demo video narration: Amazon Polly (Kajal), made with `backend/make_voiceover.py`.
