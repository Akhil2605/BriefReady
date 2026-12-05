# BriefReady

**Make the unknown visible before work begins.**

BriefReady is an AI-powered project brief review platform built for **CodeCrafters India 2026 (Round 2)**. It analyzes raw, vague, or incomplete client project requests and separates verified facts from subjective assumptions, missing information, and decisions awaiting client approval.

---

## Core Principle

**Never turn assumptions into confirmed requirements.**

Every requirement listed as confirmed must be backed by an exact verbatim quotation traced directly to the original client request. Subjective descriptors (such as `"modern"`, `"quickly"`, `"attractive"`, or `"easy to use"`) and absent details (such as deadlines, budgets, required pages, or technology selections) are surfaced explicitly instead of guessed.

---

## Key Features

- **Request Analyzer**: Multiline client request input with live character counter, sample request loader, clear/reset controls, input validation, duplicate-submit protection, and live stage progress during streaming.
- **Original Request Evidence Panel**: Renders unmodified request text split deterministically by verified character offsets (`start_offset`, `end_offset`) into plain React text + `<mark>` buttons (overlapping ranges merged, no `dangerouslySetInnerHTML`) with bidirectional click/<kbd>Enter</kbd>/<kbd>Space</kbd> scroll & focus linking and `"Verified in request"` badge gating.
- **Specification Readiness Score & Ranked Questions**: Computes a deterministic weighted readiness score (`Critical=3`, `Important=2`, `Optional=1`; `0-39 Not ready`, `40-74 Needs clarification`, `75-100 Ready to plan`) with `"X of Y details confirmed"`, and displays deduplicated clarification questions sorted `Critical > Important > Optional` showing which gap each resolves.
- **Client Reply Loop (`POST /api/apply-reply`)**: Evaluates a pasted client reply with one Gemini call (or explicit rule-based fallback), verifies quoted answers directly against the reply (keeping vague answers `Unclear` and never auto-applying unverified claims), previews before/after status diffs and score change, preserves manual brief edits on `Accept` / `Accept all verified`, and propagates accepted upgrades to linked workflow nodes.
- **Four-Lens Analysis**:
  1. **Confirmed Requirements** — Explicitly stated scope with verbatim evidence quotation and explanation (`Client Provided`).
  2. **Unclear Statements** — Ambiguous words or phrases with why they are unclear and what needs defining.
  3. **Missing Information** — Domain-relevant gaps (pages, integrations, target audience, timeline, budget, content owner, acceptance criteria) prioritized by impact (`AI Suggested`).
  4. **Decisions Pending** — Open architectural, design, and scope sign-offs awaiting approval (`Awaiting Confirmation`).
- **Scope Risks & Automatic External Research**: Identifies concrete delivery risks and automatically queries Google Search grounding behind the scenes when technical standards or third-party integrations require verification (with a 5-minute 429 cooldown circuit breaker), displaying retrieved URLs and timestamps separately (`External Reference`).
- **Editable 13-Field Project Brief**: Structured brief where `"Not specified"` marks absent details, user edits are preserved across sections, and individual sections can be regenerated independently.
- **Deliverables Checklist**: Interactive checklist tailored to the project type with progress tracking, inline editing, adding, deleting, and copy export.
- **Client Clarification Questions**: Prioritized (`Critical`, `Important`, `Optional`) questions linked to specific gaps, editable inline, with single-question and copy-all actions.
- **Interactive Workflow Visualization (`@xyflow/react`)**: Lazy-loaded interactive flowchart viewer and editor generating only categories supported by available project facts (`Project Lifecycle`, `User Journey`, `Business Process`, `Development`, `Decision Gates`) with Start/End pills, Process rectangles, SVG Diamond decision nodes (`Yes`/`No` branches), node/edge details inspector, add/remove/connect/disconnect editing, `localStorage` caching preserving manual edits on regenerate, and pure-frontend PNG, SVG, PDF, and JSON exports (zero image-generation APIs).
- **Deterministic Python Validation & Industry-Neutral Fallback**: Verifies verbatim evidence quotations, strips unstated assumptions (industries, timelines, budgets, tech stacks), deduplicates entries, and provides explicit user-triggered offline fallback (`use_fallback: true`) if the AI service errors or times out rather than silently masking failures.

---

## Technology Stack & Architecture

- **Frontend**: React 19, TypeScript, Vite, Tailwind CSS v4, `@xyflow/react`, Lucide icons (`lucide-react`).
- **Backend**: Python 3, Flask 3, Pydantic v2, Flask-CORS, Gunicorn.
- **AI Engine**: Google GenAI Python SDK (`google-genai >= 3.5.0`) using the **Interactions API** (`client.interactions.create`, `stream=True`) with slim structured JSON schema output (`SlimGeminiExtractionOutput`, `SlimWorkflowsOutput`), `thinking_level=low` on `gemini-3.5-flash-lite`, `max_output_tokens=6144`, `store=False` for privacy, and automatic `google_search` grounding when relevant.
- **Validation Layer**: Pure-Python verification (`backend/validator.py`, `backend/workflow_engine.py`) enforcing verbatim quote matching, unstated industry/tech/date guards, workflow category support checks, deduplication, and brief integrity checks. (`/api/workflows/generate` added alongside `/api/analyze/stream` and `/api/regenerate-section`.)

```
┌───────────────────────────┐       HTTP / SSE        ┌──────────────────────────────────┐
│  React + TypeScript SPA   │ ──────────────────────► │         Flask REST API           │
│  (frontend/src/)          │                         │         (backend/app.py)         │
│  • Request Analyzer       │ ◄────────────────────── │  • POST /api/analyze/stream      │
│  • Progressive Findings   │                         │  • POST /api/analyze             │
│  • Evidence Highlighter   │                         │  • POST /api/regenerate-section  │
│  • 13-Field Brief Editor  │                         │  • GET  /api/health              │
└───────────────────────────┘                         └───────────────┬──────────────────┘
                                                                      │
                                             ┌────────────────────────┴────────────────────────┐
                                             ▼                                                 ▼
                            ┌──────────────────────────────────┐             ┌──────────────────────────────────┐
                            │   Gemini Interactions Service    │             │     Python Validation Engine     │
                            │   (backend/gemini_service.py)    │────────────►│     (backend/validator.py)       │
                            │   • Streamed slim JSON schema    │             │     • Verbatim quote matching    │
                            │   • Low thinking latency budget  │             │     • Industry/tech/date guard   │
                            │   • Auto Google Search + 429 CB  │             │     • Deduplication & labels     │
                            └────────────────┬─────────────────┘             └──────────────────────────────────┘
                                             │ Explicit error on failure + user-triggered offline review
                                             ▼
                            ┌──────────────────────────────────┐
                            │  Industry-Neutral Fallback Engine│
                            │   (backend/fallback_engine.py)   │
                            └──────────────────────────────────┘
```

---

## How Gemini Is Used & How External Data Is Handled

1. **Primary Source of Truth**: Only the pasted client request is treated as confirmed client scope.
2. **Gemini Reasoning (`GEMINI_MODEL`)**: Uses `gemini-3.5-flash-lite` with `thinking_level=low` by default via `client.interactions.create(..., stream=True, store=False)` and slim structured JSON schema enforcement (`SlimGeminiExtractionOutput`, hydrated cleanly into 13-field briefs and lists).
3. **Automatic Web Research**: Enabled by default (`ENABLE_WEB_RESEARCH=true`) when requests mention integrations, APIs, payment gateways, or compliance standards. Retrieved sources are parsed from `url_citation` annotations and displayed separately (`External Reference`) without polluting confirmed requirements; HTTP 429 search quota responses trigger a fast 5-minute cooldown skip.
4. **Validation & Explicit Error Handling**: Every Gemini response is checked by `backend/validator.py`. Any confirmed requirement lacking a real substring match or introducing unstated industry verticals, tech stacks, budgets, or deadlines is automatically downgraded to `Pending Decisions` or `Unclear Statements`. API timeouts and rate limits return explicit errors with Retry and Basic Offline Review options rather than silently masking failures.

---

## Environment Configuration

Copy `.env.example` to `.env` for local development (never commit `.env`):

```env
GEMINI_API_KEY=your_key_here
GEMINI_MODEL=gemini-3.5-flash-lite
GEMINI_THINKING_LEVEL=low
FLASK_ENV=development
PORT=5000
ENABLE_WEB_RESEARCH=true
```

---

## Running Locally

### 1. Backend Setup

```bash
python -m venv .venv
# Windows:
.venv\Scripts\activate
# macOS/Linux:
# source .venv/bin/activate

pip install -r requirements.txt
python -m backend.app
```

The backend runs on `http://127.0.0.1:5000`.

### 2. Frontend Setup (Development)

```bash
cd frontend
npm install
npm run dev
```

Vite runs on `http://127.0.0.1:5173` and proxies `/api/*` requests to `http://127.0.0.1:5000`.

### 3. Production Build (Single-Service Preview)

```bash
cd frontend
npm run build
cd ..
python -m backend.app
```

Flask automatically serves `frontend/dist` when built.

### 4. Automated Tests

```bash
pytest -v tests/
```

---

## Deploying to Render

This repository includes `render.yaml` and `Procfile` configured for a single Python Web Service that builds the React frontend and serves both the static SPA and `/api/*` endpoints via Gunicorn:

1. Push this repository to GitHub (confirm `.env` is excluded via `.gitignore`).
2. Create a new **Web Service** (or Blueprint) in Render pointing to the GitHub repository.
3. Verify settings (or load automatically from `render.yaml`):
   - **Build Command**: `cd frontend && npm ci && npm run build && cd .. && pip install -r requirements.txt`
   - **Start Command**: `gunicorn backend.app:app --bind 0.0.0.0:$PORT --timeout 120 --workers 2 --threads 4`
   - **Health Check Path**: `/api/health`
4. Under **Environment → Environment Variables** in Render, add:
   - `GEMINI_API_KEY`: `<your Google AI Studio Gemini API key>` (secret)
   - `GEMINI_MODEL`: `gemini-3.5-flash-lite`
   - `GEMINI_THINKING_LEVEL`: `low`
   - `FLASK_ENV`: `production`
   - `ENABLE_WEB_RESEARCH`: `true`
5. Deploy and verify `/api/health` returns `"ai_configured": true` without exposing any secret values.

---

## Privacy & Limitations

- **Stateless Processing**: Client requests are processed in memory and are not saved to a database or written to application logs.
- **No Server-Side Interaction Retention**: Gemini calls explicitly pass `store=False`.
- **No Automated Client Sending**: All generated briefs, checklists, and clarification questions remain drafts for human review and manual copy/edit.
- **Limitations**: Non-text file uploads (PDFs, images) are intentionally excluded from this Round 2 prototype. Rule-based fallback analysis provides reliable structural triage when offline or out of quota, though contextual depth is higher with Gemini active.

---

## Attribution

Visual and interface craftsmanship principles were adapted from [**unslop**](https://github.com/heydamir/unslop) by Damir Sokolovsky ([@heydamir](https://x.com/heydamir)), used under the **CC BY 4.0** license.
