# Saaf Saans

Your day, rescheduled around the smog.

Add your family's outdoor plans and Saaf Saans moves each one to the cleanest time that still fits, with a one-line reason.

## Run it without AWS (Windows PowerShell)

Frontend only, with saved data:

```powershell
cd frontend
npm ci
npm run dev          # http://localhost:5173
```

Frontend and backend together, with the live forecast and fixed rules. First terminal:

```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt pytest
python local_server.py --no-agent    # http://localhost:8000
```

Second terminal:

```powershell
cd frontend
Set-Content .env.local "VITE_API_URL=http://localhost:8000"
npm run dev
```

## Tests

```powershell
cd backend;  python -m pytest -q tests
cd ..\frontend;  npm test;  npm run build
```

## Deploy

1. Backend, from `backend`. Use your project region (`ap-southeast-2`) and accept the default `ModelId`:

   ```powershell
   .\build_layer.ps1   # Linux packages for Lambda
   sam build
   sam deploy --guided --region ap-southeast-2
   ```

   Answer `y` when it warns that the two API routes have no authorization. Copy the `ApiUrl` it prints.

2. Test the API:

   ```powershell
   curl.exe -X POST "<ApiUrl>/plan" -H "content-type: application/json" --data "@sample_request.json"
   ```

   `"agent_used": true` means Bedrock is working. If it says `false`, the app still works with rule-based reasons. Run `sam logs --stack-name saaf-saans` to see why.

3. Frontend: in the Amplify console, create an app from the GitHub repo, choose the branch, tick the monorepo option and set the app root to `frontend`. Add the environment variable `VITE_API_URL` with the `ApiUrl`, then deploy. If you change the variable later, redeploy, because it is built into the page.

4. Lock the API to your site. Use the Amplify URL with no slash at the end:

   ```powershell
   sam deploy --parameter-overrides AllowedOrigin=https://main.xxxx.amplifyapp.com
   ```

   After this, `localhost` can no longer call the deployed API.

## Credits

- Air-quality data: [Open-Meteo.com](https://open-meteo.com/), Copernicus Atmosphere Monitoring Service (CAMS).
- Typeface: Anek Latin by Ek Type, SIL Open Font License.

Guidance based on a model forecast, not medical advice.
