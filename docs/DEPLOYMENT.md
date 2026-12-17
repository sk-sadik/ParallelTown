# AegisGrid / ParallelTown — Deployment (Vercel + Render)

Split deployment: **frontend on Vercel** (static Vite build) and **backend on
Render** (FastAPI + WebSocket). Vercel cannot host the backend because `/ws` is a
long-lived clock loop and the Telegram client runs a `getUpdates` long-poll.

```
Browser ──HTTPS──> Vercel (frontend/dist)
        └─WSS───> Render web service (uvicorn app.main:app)
                        └─HTTPS──> Telegram Bot API (only when the switch is ON)
```

---

## 1. Render (backend)

| Setting | Value |
|---|---|
| Type | Web Service (Python) |
| Instances | **1** (state is in-memory; scaling breaks replays and Telegram polling) |
| Build command | `pip install -r backend/requirements.txt` |
| Start command | `cd backend && uvicorn app.main:app --host 0.0.0.0 --port $PORT` |
| Health check | `/health` |
| Python | 3.12 (matches CI) |

`render.yaml` in the repo root encodes this. Do **not** set the root directory to
`backend/` unless you keep the repository cloning intact — `app/main.py` reads
`../contract/api_contract.json`.

### Environment variables

| Variable | Required | Notes |
|---|---|---|
| `AEGIS_VENUE_ORIGIN` | yes | Deployed frontend origin, e.g. `https://paralleltown.vercel.app` |
| `AEGIS_CORS_ORIGINS` | optional | Comma-separated extra origins |
| `AEGIS_CORS_ORIGIN_REGEX` | optional | e.g. `https://.*\.vercel\.app` for previews |
| `AEGIS_TELEGRAM_BOT_TOKEN` | optional | Bot token |
| `AEGIS_TELEGRAM_CHAT_ID` | optional | Manager chat id |
| `AEGIS_TELEGRAM_ENABLED` | optional | **`0` (default)** = Telegram OFF at boot |
| `AEGIS_LLM_PROVIDER` | optional | `none` (default), `groq`, `gemini`, `anthropic`, `mock` |
| `GROQ_API_KEY` | optional | Needed for `groq` |

Never commit `backend/.env` — it is gitignored. Set secrets in the Render
dashboard only.

---

## 2. Vercel (frontend)

Because `src/state/contractData.ts` imports `../../../contract/api_contract.json`,
the safest project layout is **Root Directory = repository root** (leave the
field empty when importing the repo). The included `vercel.json` then does:

| Setting | Value |
|---|---|
| Framework | Vite |
| Install command | `npm ci --prefix frontend` |
| Build command | `npm run build --prefix frontend` |
| Output directory | `frontend/dist` |

Alternative: Root Directory = `frontend` **and** enable
*"Include source files outside of the Root Directory in the Build Step"* in
Project Settings → General.

### Build-time variables (Project → Settings → Environment Variables)

| Variable | Example |
|---|---|
| `VITE_API_BASE_URL` | `https://paralleltown-api.onrender.com` |
| `VITE_WS_URL` | `wss://paralleltown-api.onrender.com/ws` |

Vite inlines these at build time — redeploy after changing them.

---

## 3. The Telegram switch

The backend boots with Telegram **OFF** unless `AEGIS_TELEGRAM_ENABLED` is truthy.
A single switch in the dashboard header (and on the Developer page) controls every
outbound message: autonomous briefings, manual events, re-briefs, status edits and
resends.

- `GET  /notify/telegram` → `{configured, enabled}`
- `POST /notify/telegram` `{"enabled": true|false}` → `{configured, enabled}`
- `GET  /health/integrations` → `telegram.enabled` (additive)

When the switch is OFF the approval record, the 90 s timeout fallback and the
dashboard decision buttons still work; only the Bot API calls are skipped. The
switch is process-global and resets to the env default on restart.

---

## 4. Smoke test after deploying

```bat
curl https://<service>.onrender.com/health
curl https://<service>.onrender.com/state
curl https://<service>.onrender.com/notify/telegram
curl -X POST https://<service>.onrender.com/notify/telegram -H "Content-Type: application/json" -d "{\"enabled\":true}"
```

Then open the Vercel URL, press Enter, and check:

1. Header shows `BACKEND: LIVE` and the sim clock ticks.
2. `TELEGRAM: OFF` (or `NOT CONFIGURED`) is visible; toggling it flips the label
   and `GET /notify/telegram` agrees.
3. Submit a hazard chip → 8-stage playback → pending approval with a countdown.
4. Approve → applied; the clock resumes.
5. Audit Replay → open the plan → hash match.

---

## 5. Known limits of this deployment

- **In-memory state**: a Render restart (or free-tier spin-down) resets the
  simulation and drops replay IDs, so old `/replay/{id}` links return 404.
- **One shared session**: the frontend does not send `X-Session-Id` (and browsers
  cannot set WS headers), so every visitor shares the `default` session and its
  approval queue.
- **Public write endpoints**: anyone with the URL can `/reset`, `/event` or flip
  the Telegram switch. Add an admin token before a public launch if that matters.
- **Telegram polling is single-consumer**: do not run a local dev backend on the
  same bot token while Render is live (HTTP 409 conflicts, lost callbacks).
- **Cold start**: Render free tier sleeps after ~15 min idle; the first request
  can take 30–60 s. The UI retries the WebSocket with backoff.
