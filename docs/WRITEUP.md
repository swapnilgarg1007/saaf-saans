# Saaf Saans: your day, rescheduled around the smog

**Team Frostbyte** (Swapnil Garg, Sibayan Mitra) · Winter Hacks 2026, WeMakeDevs × AWS

- **Live app:** https://main.d2lukrq7qaq2tq.amplifyapp.com (saved demo day: add `?demo`)
- **Code:** https://github.com/swapnilgarg1007/saaf-saans
- **Demo video:** https://youtu.be/MSUD84rfx8s

## Inspiration

In the forecast for Delhi on Saturday 19 December 2026, PM2.5 was about **92 µg/m³ at 7 AM and 43 at 3 PM**: less than half, on the same day, in the same city. Every winter, cold and still air traps smog near the ground across Delhi-NCR and North India. The dirtiest hours are early morning, exactly when elders walk, children go to sport practice and parents ride to work.

Air-quality apps show a number, but nobody tells a family *when* to go out. The people who need cleaner air most (children, elders, anyone with asthma or a heart condition) get the least help.

## What it does

A parent describes the family's day in one sentence and gets back a plan the whole family can act on.

- **Plain words in, English or Hindi, typed or spoken.** "Papa has asthma and walks at 7. Aarav has cricket 6:30 till 8, then school from 8 to 2. I ride my bike to office at 9." Amazon Nova Pro fills in the people, their health needs and every plan, for the family to check. Tap **Speak** and Amazon Transcribe writes it down live.
- **A plan with reasons.** Each activity moves to the cleanest time that still fits, with one line of why: "Move Papa's morning walk from 7 AM to 3 PM, when PM2.5 falls from about 92 to 43." A smog timeline shows where each plan went, and a "smog avoided" figure adds it up (205 → 101 µg/m³·h, 51% less).
- **Real life respected.** School and office hours stay free (Aarav's cricket moves to 3 PM, after school). A commute only shifts for a real gain, with an N95 when the air is bad. When no hour is safe for someone, the plan says to stay indoors.
- **Checked against real monitors.** The forecast is compared with the nearest government station (OpenAQ). If the station reads higher, the next hours are raised; a lower reading never lowers them.
- **Heard, not just read.** Amazon Polly reads each person's plan aloud in Hindi or English, with captions.
- **Shared with the family.** A WhatsApp link (kept 7 days) opens the plan on Papa's own phone, with no account and no app to install. An optional 5:30 AM email (Amazon SNS) sends everyone that day's new times.
- **Follow-up questions in either language.** "Can Papa still go at 8?" gets "Better not. At 8 AM PM2.5 is forecast at about 91, above Papa's limit of 60. 3 PM is the better time, at about 43." Medical questions are sent to a doctor.
- **A route for the walk.** Amazon Location Service suggests a walking or jogging loop nearby, through a park where there is one.

## How we built it

A React app on **AWS Amplify Hosting** calls one Python 3.12 **AWS Lambda** behind **Amazon API Gateway**, all deployed with **AWS SAM**. The Lambda runs a **Strands Agents** agent on **Amazon Nova Pro** in **Amazon Bedrock**.

A plan takes a few seconds: fetch the hourly PM2.5 forecast (Copernicus CAMS through Open-Meteo), check it against the nearest monitor (OpenAQ), score every start time with fixed rules against India's CPCB bands, let the agent choose and explain, then check its answer in code.

| AWS service | What it does |
|---|---|
| Amazon Bedrock (Nova Pro) | Reads plain words into plans, chooses between safe times, writes reasons, answers follow-ups |
| Strands Agents | The agent framework, with structured output and a time-checking tool |
| Amazon Transcribe | Live speech to text in the browser, Indian English or Hindi |
| Amazon Polly | Hindi and English voice (Kajal neural) |
| AWS Lambda | The whole backend |
| Amazon API Gateway | Public HTTP API with CORS and rate limits |
| Amazon DynamoDB | Share links and morning-email sign-ups, deleted automatically (TTL) |
| Amazon Location Service | Parks nearby, walking and jogging loops, the map |
| Amazon SNS + EventBridge | The 5:30 AM family email; EventBridge also keeps the Lambda warm |
| AWS Secrets Manager | Signs each plan, so a share link can only save a plan the planner made |
| AWS Amplify Hosting | Builds and hosts the React app from GitHub |
| AWS SAM | The backend as code |

## Keeping the AI honest

Air quality is health information, so the model never invents a number or a time. Fixed rules do the scoring; the AI only reads, chooses and explains.

- **Rules first.** Plain Python scores every start time against CPCB PM2.5 bands, using the limit of the most sensitive person going (60 µg/m³ for a child, an elder or anyone with asthma or a heart condition).
- **The model only picks.** It can choose the usual time or one of up to three scored times, never a time the rules call unsafe. Every card says whether Nova Pro or the rules chose it.
- **Every number is checked.** Each PM2.5 value, percentage, clock time and name in a reason must come from the data; otherwise a rule-written reason replaces it, and the rejection is logged to CloudWatch.
- **Plain words are checked too.** Code keeps the vehicle and destination the family wrote, keeps a time that ends right before school in the morning, and drops a time window the model copied from the activity itself.
- **It still works without the AI.** If Bedrock is slow or busy, the app returns a rules-only plan. The spoken Hindi comes from fixed templates, not the model.
- **Tested.** 322 backend and 38 frontend tests run on GitHub Actions on every push.

## Challenges we ran into

- **The usual AQI number was useless for planning.** India's and the US AQI for PM2.5 are 24-hour averages, so they barely move through the day. We score hourly PM2.5 against CPCB bands instead.
- **Models copy their instructions.** Nova Pro once copied an example activity ("Scooter ride home") into a family's plan, read "cricket 6:30 till 8, then school" as an evening, and on submission day turned "walks at 7 every morning" into a 7:00–7:45 limit that left nothing to move. Each slip became a code check and a test.
- **A coarse forecast.** The CAMS model is about 45 km wide; on 19 December a monitor read 150 µg/m³ while the model said 61. That is why we added the station check, which only ever raises the forecast.
- **Deploying from Windows.** SAM pulled in a Windows-only package for Lambda, which runs Linux, so we build the dependencies as a Linux layer from a pinned list.
- **Cold starts.** The first request took 7.4 seconds; an EventBridge schedule keeps the function warm.

## Accomplishments we're proud of

A working product, not a mock-up: live forecasts for any place in India checked against real monitors, a real agent on Bedrock with every answer verified, Hindi speech in and out, WhatsApp sharing, a morning email and a walking map, built and deployed in one weekend.

## What we learned

- **Even a strong model needs a frame.** Deterministic code scores the options and checks every answer; the model chooses and explains. That gave us both safety and natural language.
- **Test on the live system.** Most of our best fixes came from using the deployed app the way a judge would.
- **Design the fallback first.** Every AI feature still does something useful when the model is unavailable.

## What's next

- **School and coach mode:** one coach moving practice protects a whole team.
- **WhatsApp morning alerts**, so nobody has to open the app.
- **Fog and visibility warnings** for early commutes.
- **Plans for outdoor workers and delivery riders**, who spend hours in the smog every day.

## AI tools used

Claude by Anthropic helped write the code, tests and documentation. Inside the app, Amazon Nova Pro on Bedrock does the language work described above.

*Data: Open-Meteo.com and Copernicus CAMS (forecast), OpenAQ (CPCB monitors), © OpenStreetMap contributors (place search). Guidance based on a model forecast, not medical advice.*
