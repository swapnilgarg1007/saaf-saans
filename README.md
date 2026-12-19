# Saaf Saans

**Your day, rescheduled around the smog.**

[![Tests](https://github.com/swapnilgarg1007/saaf-saans/actions/workflows/tests.yml/badge.svg)](https://github.com/swapnilgarg1007/saaf-saans/actions/workflows/tests.yml)

**Live app: https://main.d2lukrq7qaq2tq.amplifyapp.com**

**Demo video: YOUTUBE_LINK**

Built for Winter Hacks 2026 (WeMakeDevs × AWS) by team **Frostbyte**: Swapnil Garg and Sibayan Mitra.

![Results page: 2 plans moved to cleaner air. Aarav's cricket goes from 6:30 AM and Papa's walk from 7 AM to 3 PM, when the smog drops below Papa's limit](docs/images/results.jpg)

## The problem

Every winter, cold, still air traps smog close to the ground across Delhi-NCR and North India. The worst hours are early morning. That's exactly when elders walk, children play sport and parents ride to work.

The air changes a lot within one day. In the forecast issued on 18 December 2026, Delhi's PM2.5 for the next day was **91 µg/m³ at 7 AM and 41 at 3 PM**: less than half. Moving a walk by a few hours means breathing much cleaner air. Air-quality apps show the current number, though, and most families can't turn an hourly forecast into a plan. The people who need cleaner air most, children, elders and anyone with asthma or a heart condition, get the least help.

## What Saaf Saans does

- **Shows the air right now.** A small widget has one face and one slider for the next 24 hours. The face and its colours follow the PM2.5 forecast for whoever is going, a small sun marks the hours that are fine for a child or elder (limit 60) or an adult (limit 120), and it rolls to the best time to go out on its own. Below it is what the nearest government monitor measured, for example *"Measured nearby: 142 at ITO (CPCB), 3.4 km away"*.
- **Plans the family's day.** Add each outdoor plan and who's going. Saaf Saans moves each plan to the cleanest time that still fits, and explains why in one line, for example *"Move Papa's walk from 7 AM to 3 PM, when PM2.5 falls from about 91 to 41."*
- **Reads plain words, typed or spoken.** *"Papa has asthma and walks at 7. Aarav has cricket 6:30 till 8, then school from 8 to 2."* fills in the whole form for the family to check. Tap **Speak** to say it in English or Hindi: Amazon Transcribe writes it down live as you talk.
- **Draws the day as one picture.** The smog is a row of blocks across 24 hours, with a dashed line at the limit of the most sensitive person going out. Arrows show where each plan moved.
- **Shows the smog avoided.** For example "200 → 94 µg/m³·h": the PM2.5 level times the hours outdoors, before and after the moves, under the chart, with each person's percentage in the headline.
- **Checks the forecast against real monitors.** The 45 km model is compared with the latest PM2.5 from a government station within 25 km (through OpenAQ). If the station reads higher, the next few hours are raised towards it. A lower reading never lowers the forecast, so one sensor can't make bad air look safe. The results page names the station.
- **Works around real life.** School and office hours in a note are kept free. If no hour is safe, it suggests doing the activity indoors. A commute moves to the cleanest time it can (up to an hour either way), with an N95. Anyone going out when PM2.5 is above 90 is told to wear an N95, even if that's within their own limit.
- **Speaks to the people at risk.** Amazon Polly reads each person's plan aloud in **Hindi** or English, with captions. One language switch sets every Play button.
- **Shares on WhatsApp.** A link that works for 7 days lets Papa open the plan on his own phone. A shared plan opens in **Hindi** (with a switch to English), with one big **Play** button at the top and another on each person's plan.
- **Remembers the family.** The people and plans stay on that device, so the next day is one tap: **Plan tomorrow**. **Forget us** clears it and stops the emails.
- **Emails everyone in the morning.** Add an address for each person and the whole family's day arrives at 5:30 AM: each plan, its time and its PM2.5. Each person confirms once from their own inbox, and every email has an unsubscribe link.
- **Finds a route near you.** Pick a walk or a jog and 15, 30 or 45 minutes. It draws a loop on an Amazon Location map, through a park if one is close and off main roads where it can. Press **Start** and a blue dot follows you, with distance, time and pace.
- **Answers follow-ups, in English or Hindi.** "Can Papa still go at 8?" or *"क्या आरव शाम 6 बजे खेल सकता है?"* is answered from the same forecast, with real numbers, in the language it was asked. It also answers "in the evening" or "tonight" from the rules, understands "now" and "noon", knows when a time has already passed or clashes with school, never contradicts the plan on a bad day, and sends questions about symptoms or medicines to a doctor.
- **Easy to learn.** The **Help** button walks through each part of the page, on phones and computers.

| Describe your day | Check the details |
|---|---|
| ![Opening screen: Delhi skyline in smog, PM2.5 91 at 7 AM, with a box to type or speak your day](docs/images/opening.jpg) | ![Planner: family members with their health type, and one line per outdoor plan](docs/images/planner.jpg) |

### Try it

1. Open the [live app](https://main.d2lukrq7qaq2tq.amplifyapp.com).
2. Click **Try Meera's day**, then **Fill in the form**, then **Plan my day**.
3. Press **Play for Papa** to hear it in Hindi, and **Send on WhatsApp** to share it.

Add [`?demo`](https://main.d2lukrq7qaq2tq.amplifyapp.com/?demo) to the address to use one real Delhi forecast saved on 18 December 2026, with the same numbers as the video.

## How it works

```mermaid
flowchart LR
  B["Family's browser<br/>React on AWS Amplify"] -->|"/plan /parse /speak /ask /listen<br/>/station /route /family /shared/{id}"| G["Amazon API Gateway<br/>HTTP API, rate-limited"]
  B <-->|"microphone audio, live words<br/>(signed WebSocket from /listen)"| T["Amazon Transcribe<br/>streaming, en-IN / hi-IN"]
  G --> L["AWS Lambda<br/>Python 3.12"]
  L -->|"hourly PM2.5"| O[("Open-Meteo<br/>CAMS forecast")]
  L -->|"latest station reading"| Q[("OpenAQ<br/>CPCB monitors")]
  L --> R["Fixed rules<br/>CPCB bands, busy times"]
  R -->|"up to 3 safe times per plan"| A["Strands agent<br/>Amazon Nova Lite on Bedrock"]
  A -->|"choice and reason"| C{"Code checks every<br/>time and number"}
  L -->|"Hindi or English speech"| P["Amazon Polly"]
  L <-->|"share links, 7-day expiry"| D[("Amazon DynamoDB")]
  E["Amazon EventBridge<br/>every 5 minutes"] -->|"keep warm"| L
  E2["Amazon EventBridge<br/>5:30 AM daily"] --> M["AWS Lambda<br/>morning email"] -->|"each family's plan"| S["Amazon SNS<br/>email"]
  L -->|"parks and walking loops"| W["Amazon Location<br/>Places and Routes"]
  B -->|"map tiles"| W
```

1. **Read the forecast.** Hourly PM2.5 for the city from the Copernicus (CAMS) model, through Open-Meteo. If a station within 25 km has a reading from the last 3 hours that is higher than the model, the forecast is raised, by at most 1.8 times. The correction fades over about 6 hours, because this morning's reading says little about tomorrow afternoon.
2. **Score every start time with fixed rules.** Each time gets its CPCB air-quality band, and a verdict of good, ok or unsafe using the limit of the most sensitive person going: 30 / 60 µg/m³ for children, elders and asthma or heart conditions, and 60 / 120 for healthy adults. **The bands are CPCB's; the personal limits are our own choice.** We set children and elders to 60 because CPCB's [AQI table](https://ies.gov.in/arthapedia/concept/national-air-quality-index) says the "Moderately Polluted" band (61–90) can cause breathing discomfort for children and older adults, as well as people with lung or heart disease. Busy times written in a note are kept free.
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
| **Amazon Location Service** | Map tiles, parks nearby (Places) and walking loops (Routes). Fixed rules pick the loop: length, a park, and the share on main roads |
| **Amazon SNS** | The morning email, with its own confirm and unsubscribe links. One topic, filtered so each message reaches one inbox |
| **AWS Lambda** | Runs the whole backend: forecast, rules, agent, voice, sharing, routes, morning email |
| **Amazon API Gateway** (HTTP API) | Public API with CORS and rate limits that slow down Bedrock spending |
| **Amazon DynamoDB** | Stores shared plans for 7 days, and families with a morning email for 60 (TTL) |
| **Amazon EventBridge** | Sends the morning emails at 5:30 AM, and warms the Lambda every 5 minutes so the first request is fast |
| **AWS Amplify Hosting** | Builds and hosts the React app from GitHub on every push |
| **AWS SAM** (AWS open source) | Infrastructure as code: `backend/template.yaml` |

## Keeping the AI honest

Air quality is health information, so the AI never makes up a number or a time:

- **Fixed rules first.** Every candidate time is scored by plain Python (`backend/src/rules.py`, `planner.py`) before the model sees it.
- **The model only chooses.** It can pick the usual time or one of up to three scored times. Anything else is rejected.
- **Every card says who chose.** Plans the AI chose are tagged "Chosen by Nova Lite", and **Why?** on every card says whether the AI or the rules chose, with the limit used. When the code rejects something the model wrote, it logs why (for example "says cleaner, but the new time isn't") as one JSON line in CloudWatch.
- **Every number is checked.** Each PM2.5 value, percentage and clock time in a reason must come from the data, and a reason can't call a time cleaner unless its number is lower. Otherwise a rule-written reason replaces it.
- **No unsafe advice.** The agent can't send anyone out at a time the rules call unsafe for the most sensitive person.
- **Busy times are enforced twice.** Both the agent and the fixed rules read notes like "school 8 to 2". The code makes sure no activity starts during school or within 30 minutes of it ending.
- **It still works without the AI.** If Bedrock is slow or unavailable, the app returns a rules-only plan instead of an error.
- **No stand-in numbers.** If the live forecast can't be fetched, the app shows an error instead of a plan. It never plans one city with another city's saved forecast.
- **The voice can't drift.** The spoken script comes from fixed templates, not the model.
- **Follow-up answers are checked too.** Questions about a time, a plan, a mask or the cleanest hour are answered straight from the forecast, never by the model. So are "Will Aarav be okay in the evening?" and "Can Papa go out today?". The AI only answers general questions. Its answer is thrown away if it says whether going out is safe (only the rules may say that), mentions a time the plan doesn't suggest, or uses a number that isn't in the forecast.
- **The right person's limit.** A question about someone who isn't in the plan ("Can my grandma go at 3?") gets no verdict: the app says who the plan has and asks for a name, instead of using another person's limit.
- **No medical advice.** Questions about medicines, inhalers or symptoms ("Papa is coughing, can he walk at 3?"), in English or Hindi, get "ask a doctor" instead of an answer.
- **The API refuses bad requests,** such as a time window that ends before it starts, a plan with nobody going, an impossible location, or fields of the wrong type. Malformed requests get a 400, never a crash, and voice text has the same length limits as the form.

Each of these has a test. There are 166 backend tests in `backend/tests` and 29 frontend tests in `frontend/tests`, and they run on every push.

## Privacy and cost

- No accounts and no login. Names can be nicknames.
- Plans, names and health tags are stored only so a share link works, and **DynamoDB deletes them after 7 days**. If you turn on the morning email, the plans and addresses are kept until you stop it, or for 60 days.
- The morning email lists names, plans and times, not health conditions. Its link opens the same shared plan as WhatsApp.
- Your exact location is used once, to find a route. It isn't stored or logged.
- The API is rate-limited (5 requests per second, bursts of 10). That slows Bedrock spending down but doesn't cap it.
- At demo scale it costs a few cents a day.

## How accurate is it?

We compared the app with official readings for Delhi on 19 December 2026:

- **The daily level matches.** CPCB's city AQI at 7 AM was 231 ("Poor"). India's AQI is a 24-hour average, and 231 means PM2.5 of roughly 100 µg/m³. The model's updated run on the morning of 19 December said 111 for 7 AM. (The 91 quoted at the top is from the forecast issued a day earlier; forecasts are refreshed as new data comes in, so the number for a given hour can change between runs.)
- **Morning peaks are higher than the model.** Individual stations read well above 200 µg/m³ at dawn. A 45 km model smooths out local peaks, which is why Saaf Saans checks the nearest station and raises the next hours when the station reads higher, and shows the measured reading on the opening screen.
- **The plan's advice holds either way.** What matters for a plan is *which hours are cleaner*. Calm, cold mornings trap smog and the afternoon sun clears it, and the model gets that shape right. Moving a walk from 7 AM to 3 PM cuts exposure even when the exact numbers are off.

## Limitations

- The forecast is a global model (about 45 km grid, 3-hourly steps). It's good at *when* the air is cleanest in a day, and can be off on the exact value, especially at morning peaks. The station check helps with the next few hours, not with a plan for tomorrow, and some places have no station with a fresh reading.
- A route is chosen for its length, a park and quieter roads. The forecast is far too coarse to say one street is cleaner than the next, so the app doesn't.
- The morning email is capped at 200 new addresses a day, and SNS allows 200 filtered subscribers on a topic by default.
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
   When it asks for `OpenAQKey`, paste a free key from [OpenAQ](https://explore.openaq.org/register) to turn on the station check, or leave it empty to use the forecast alone. Never commit the key.
2. Frontend: create an Amplify app from this repo, tick **monorepo**, set the app root to `frontend`, and set `VITE_API_URL` to the `ApiUrl` output.
3. Lock the API to your site:
   ```powershell
   sam deploy --parameter-overrides "AllowedOrigin='https://<your-app>.amplifyapp.com,http://localhost:5173' SiteUrl=https://<your-app>.amplifyapp.com"
   ```
   `SiteUrl` also locks the map key to your site and adds a link to the morning email.

`backend/README.md` documents the API.

## Repository

```
backend/    Python Lambda: rules, planner, Strands agent, voice, sharing (SAM template, tests)
frontend/   React + Vite app hosted on Amplify (tests in frontend/tests)
docs/       Screenshots and notes for the team
```

## Team Frostbyte

- Swapnil Garg
- Sibayan Mitra

## Credits

- Air-quality data: [Open-Meteo.com](https://open-meteo.com/), from the [Copernicus Atmosphere Monitoring Service (CAMS)](https://atmosphere.copernicus.eu/).
- Station readings: [OpenAQ](https://openaq.org/), from CPCB and other government monitors.
- Typefaces: Anek Latin and Anek Devanagari by Ek Type, SIL Open Font License.
- Demo video narration: Amazon Polly (Kajal), made with `backend/make_voiceover.py`.
- AI coding tools: Claude by Anthropic helped write the code, tests and documentation.
