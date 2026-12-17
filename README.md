# AegisGrid Twin

**A microgrid digital twin — simulating a small-town power grid with safety guardrails, autonomous control, and real-time visualization.**

[Live Vercel Frontend](https://paralleltown.vercel.app/) · [Backend API on Render](https://render.com) · [GitHub](https://github.com/sk-sadik/ParallelTown)

---

## 📖 Overview

AegisGrid Twin is a **FastAPI + Pydantic v2 + numpy** microgrid simulation service that:

- Models a small-town electrical network with 14 grid components (substation, transformers, solar arrays, BESS, homes, school, hospital, EV hub, water pump, cold storage, dedicated generator, etc.)
- Runs a **grid-search planner** against IEC 60076-7 thermal guardrails
- Serves **deterministic plans/replays** to a Three.js frontend
- Supports 5 scenarios + 3 trap cases for guardrail validation
- Provides **WebSocket live clock** at 1 Hz with autonomous loops
- Includes **Telegram notifications** with rate-limiting and dedup
- Fully **offline-capable** (LLM disabled by default)

### Architecture

```
┌─────────────────────┐     ┌─────────────────────┐
│   Three.js Frontend │────▶│  FastAPI Backend     │
│  (Vercel: paralleltown.vercel.app) │  (Render: paralleltown-api) │
└─────────────────────┘     └─────────────────────┘
        ▲                       ▲
        │ WebSocket (1 Hz)     │ REST API (POST/GET/WS)
        │                      │
┌─────────────────────┐     ┌─────────────────────┐
│   Session Clock     │     │  Engine (sim.py)    │
│   (clock_loop.py)   │     │  Electrical (elec.) │
│  Autonomous loop   │     │  Thermal (thermal)  │
└─────────────────────┘     └─────────────────────┘
```

---

## 🚀 Quick Start

### Prerequisites

- Python 3.11+
- `pip install -r backend/requirements.txt`

### Local Development

```bash
# 1. Clone
git clone https://github.com/sk-sadik/ParallelTown.git
cd ParallelTown/backend

# 2. Create venv (optional but recommended)
python -m venv .venv
.venv\Scripts\activate

# 3. Install deps
pip install -r requirements.txt

# 4. Set env vars (copy .env.example)
cp ../backend/.env.example .env
# Edit .env with your values (Telegram keys optional)

# 5. Run
uvicorn app.main:app --host 0.0.0.0 --port 8000
```

### API Docs

Once running, visit:
- **Swagger UI**: `http://localhost:8000/docs`
- **ReDoc**: `http://localhost:8000/redoc`
- **Health**: `http://localhost:8000/health`

---

## 🌐 Deployment

### Render

This project is configured for [Render](https://render.com) deployment.

**`render.yaml`** uses `rootDirectory: backend` since this is a monorepo with `frontend/` at the repo root.

**Environment variables** to set in Render dashboard:

| Variable | Default | Description |
|---|---|---|
| `AEGIS_TELEGRAM_ENABLED` | `"0"` | Boot default: 0 = Telegram OFF (recommended) |
| `AEGIS_TELEGRAM_BOT_TOKEN` | — | From @BotFather |
| `AEGIS_TELEGRAM_CHAT_ID` | — | From getUpdates |
| `AEGIS_VENUE_ORIGIN` | — | Deployed frontend origin (CORS) |
| `AEGIS_LLM_PROVIDER` | `"none"` | Keeps demo fully offline |
| `PYTHON_VERSION` | `"3.12.7"` | Python runtime |

The live frontend is at: **https://paralleltown.vercel.app/**

### Vercel (Frontend Only)

The frontend is a Vite + React Three Fiber app deployed on Vercel at `paralleltown.vercel.app`. It consumes the backend API.

---

## 📡 API Endpoints

| Method | Endpoint | Description |
|---|---|---|
| `GET` | `/state` | Current microgrid state |
| `POST` | `/reset` | Reset session to a scenario |
| `POST` | `/plan` | Grid-search planner (8 tiles) |
| `POST` | `/validate` | Guardrail verdict for an action |
| `POST` | `/event` | Parse & optionally apply an event |
| `POST` | `/scenarios/generate` | Generate compound scenarios |
| `POST` | `/benchmark` | Run 5 canonical + 3 trap cases |
| `POST` | `/simulate` | Simulate action on state copy |
| `POST` | `/apply` | Apply a planned action to live grid |
| `GET` | `/replay/{id}` | Get stored replay (with hash verification) |
| `WS` | `/ws` | WebSocket state tick (1 Hz) |
| `GET` | `/health` | Health check |
| `GET` | `/health/integrations` | LLM + Telegram status |
| `GET/POST` | `/notify/telegram` | Telegram switch |

See `/docs` on the live API for full request/response schemas.

---

## 🧪 Scenarios

5 canonical scenarios + 3 trap cases (defined in `contract/api_contract.json v2.9.0`):

| Scenario | Description |
|---|---|
| `baseline` | Normal operation, daytime |
| `heatwave` | High ambient temperature, increased load |
| `storm` | Weather disruption, line faults |
| `blackout` | Wide-area outage, restoration |
| `line_b_fault` | Phase-B line segment fault |

3 trap cases prove guardrail correctness:

| Trap | Purpose |
|---|---|
| `import_limit` | Exceeds import limit → veto |
| `hotspot_override` | Hotspot exceeds 105°C → veto |
| `line_overload` | Line loading > 1.0 pu → veto |

Each scenario returns exactly **8 tiles**: 1 do-nothing + 3 best approved + 3 most instructive vetoed.

---

## 🛠️ Project Structure

```
C:\aegisgrid-twin\           (workspace root)
├── backend/                 (FastAPI app)
│   ├── app/
│   │   ├── main.py          # FastAPI app, all endpoints
│   │   ├── engine/          # sim.py, clock.py, electrical.py, thermal.py, storage.py, tiers.py
│   │   ├── guardrail/       # rules.py — veto/approval logic
│   │   ├── planner/         # build_tiles, ranking, simulate
│   │   ├── replay/          # hashing, store
│   │   ├── event_parser/    # keyword + LLM two-stage parser
│   │   ├── scenario_gen/    # boundary-seeking scenario generation
│   │   ├── benchmark/       # 8/8 test suite
│   │   ├── notify/          # telegram gate + client
│   │   └── llm/             # provider interface (none/mock/gemini/anthropic)
│   ├── tests/               # 30+ pytest tests
│   ├── contract/            # api_contract.json, mocks, validation
│   └── tools/               # export_models.py
├── frontend/                (Vite + React Three Fiber)
├── contract/                # Mock payloads, validation scripts
├── render.yaml              # Render deployment config
├── vercel.json              # Vercel frontend config
└── TASKS.md                 # Phase 0–8 task board
```

---

## 📋 Task Board (TASKS.md)

The project follows 9 implementation phases (Phase 0 = setup, Phase 8 = freeze):

| Phase | Focus | Status |
|---|---|---|
| 0 | Setup (requirements, pytest.ini, CI) | ✅ DONE |
| 1 | Contract-first API on mocks | ✅ DONE |
| 2 | Engine core (clock, electrical, thermal) | ✅ DONE |
| 3 | Guardrail (rules.py) | ✅ DONE |
| 4 | Simulator, planner, selection | ✅ DONE |
| 5 | Sessions, apply, replay | ✅ DONE |
| 6 | Event parser, scenario generator, benchmark | ✅ DONE |
| 7 | Live clock loop + autonomous loop | ✅ DONE |
| 8 | Hardening and freeze (v1.0-freeze) | ✅ DONE |

**Commit**: `v1.0-freeze` at `7092c16`

All phases are complete. The project is frozen at `v1.0-freeze`.

---

## 🧩 Key Design Decisions

- **Determinism**: One `random.Random(seed)` per request; no global RNG; floats rounded to 6 decimals before hashing
- **Rank key**: `(round(ENS_kwh,3), round(0.25·\|bess_kw\|,3), round(worst_peak_hotspot_c,2))` — lower is better
- **Eight tiles**: 7 candidates (`plan_A`…`plan_G`) + `LIVE`; do-nothing + 3 best approved + 3 most instructive vetoed
- **Manager approval**: Required if `outage_active` or any Tier-2 curtailment (homes or school > 0)
- **Thermal model**: IEC 60076-7; initial state calibrated to scenario start_hotspot_c (not random 70/30 split)
- **CORS**: Allows `http://localhost:5173` locally; deployed origin from `AEGIS_VENUE_ORIGIN` env var
- **Error contract**: Out-of-scope returns HTTP 422 with verdict code; never leaks stack traces
- **Telegram**: Disabled by default (`AEGIS_TELEGRAM_ENABLED=0`); dashboard switch controls enablement
- **LLM**: Offline by default (`AEGIS_LLM_PROVIDER=none`); keyword fast path + templated narration

---

## 📄 License

This project is part of the **AegisGrid Twin** initiative. See `IMPLEMENTATION_REPORT.md` for full attribution.

---

## 👥 Team Roles

| Name | Focus |
|---|---|
| **Nikhil** | Visual standards, 14 reference tiles, `style_bible.json`, scenarios/traps, pitch assets |
| **Sadik** | 3D frontend: Three.js / React Three Fiber, 4×2 viewport grid, 5 UI tabs |
| **Husamuddin** | Backend & physics: FastAPI engine, IEC 60076-7 thermal model, guardrail, planner, replay store |

---

## 🙏 Acknowledgments

- Contract-driven development (`contract/api_contract.json` is the single source of truth)
- Pydantic models generated from contract via `python tools/export_models.py`
- Mock payloads in `contract/mocks/` (7 files)
- Reference tiles in `assets/reference_tiles/`
- Style bible: `assets/style_bible.json`
- Documentation: `docs/` directory
- Handoff guide: `docs/blueprint/AegisGrid Twin — Nikhil Complete Technical & Asset Hoff Guide.md`