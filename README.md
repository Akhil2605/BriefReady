# BriefReady

**Make the unknown visible before work begins.**

BriefReady is an AI-powered project brief review platform built for **CodeCrafters India 2026 (Round 2)**. It analyzes raw, vague, or incomplete client project requests and separates verified facts from subjective assumptions, missing information, and decisions awaiting client approval.

---

## Core Principle

**Never turn assumptions into confirmed requirements.**

Every requirement listed as confirmed must be backed by an exact verbatim quotation traced directly to the original client request. Subjective descriptors (such as `"modern"`, `"quickly"`, `"attractive"`, or `"easy to use"`) and absent details (such as deadlines, budgets, required pages, or technology selections) are surfaced explicitly instead of guessed.

---

## Key Features

- **Request Analyzer**: Multiline client request input with live character counter, sample request loader, clear/reset controls, input validation, and duplicate-submit protection.
- **Original Request Evidence Panel**: Preserves the unmodified client request and highlights verbatim quotations linked to confirmed requirements and unclear phrases.
- **Four-Lens Analysis**:
  1. **Confirmed Requirements** — Explicitly stated scope with verbatim evidence quotation and explanation (`Client Provided`).
  2. **Unclear Statements** — Ambiguous words or phrases with why they are unclear and what needs defining.
  3. **Missing Information** — Domain-relevant gaps (pages, integrations, target audience, timeline, budget, content owner, acceptance criteria) prioritized by impact (`AI Suggested`).
  4. **Decisions Pending** — Open architectural, design, and scope sign-offs awaiting approval (`Awaiting Confirmation`).
- **Scope Risks & Optional External Research**: Identifies concrete delivery risks and optionally runs Google Search grounding when technical standards or third-party integrations require verification, displaying retrieved URLs and timestamps separately (`External Reference`).
- **Editable 13-Field Project Brief**: Structured brief where `"Not specified"` marks absent details, user edits are preserved across sections, and individual sections can be regenerated independently.
- **Deliverables Checklist**: Interactive checklist tailored to the project type with progress tracking, inline editing, adding, deleting, and copy export.
- **Client Clarification Questions**: Prioritized (`Critical`, `Important`, `Optional`) questions linked to specific gaps, editable inline, with single-question and copy-all actions.
- **Deterministic Python Validation & Fallback Engine**: Verifies verbatim evidence quotations, strips unstated assumptions (timelines, budgets, tech stacks), deduplicates entries, and provides a transparent rule-based fallback if the Gemini API key is missing, quota is reached, or network fails.

---

## Technology Stack & Architecture

- **Frontend**: React 19, TypeScript, Vite, Tailwind CSS v4, Lucide icons (`lucide-react`).
- **Backend**: Python 3, Flask 3, Pydantic v2, Flask-CORS, Gunicorn.
- **AI Engine**: Google GenAI Python SDK (`google-genai >= 3.5.0`) using the **Interactions API** (`client.interactions.create`) with structured JSON output (`response_format`), configurable `thinking_level`, `store=False` for privacy, and optional `google_search` grounding.
- **Validation Layer**: Pure-Python verification (`backend/validator.py`) enforcing verbatim quote matching, assumption stripping, duplicate removal, and brief integrity checks.

```
┌───────────────────────────┐       HTTP / JSON       ┌──────────────────────────────────┐
│  React + TypeScript SPA   │ ──────────────────────► │         Flask REST API           │
│  (frontend/src/)          │                         │         (backend/app.py)         │
│  • Request Analyzer       │ ◄────────────────────── │  • POST /api/analyze             │
│  • Evidence Highlighter   │                         │  • POST /api/regenerate-section  │
│  • 13-Field Brief Editor  │                         │  • GET  /api/health              │
│  • Checklist & Questions  │                         └───────────────┬──────────────────┘
└───────────────────────────┘                                         │
                                             ┌────────────────────────┴────────────────────────┐
                                             ▼                                                 ▼
                            ┌──────────────────────────────────┐             ┌──────────────────────────────────┐
                            │   Gemini Interactions Service    │             │     Python Validation Engine     │
                            │   (backend/gemini_service.py)    │────────────►│     (backend/validator.py)       │
                            │   • Structured JSON schema       │             │     • Verbatim quote matching    │
                            │   • Configurable thinking_level  │             │     • Unstated tech/date guard   │
                            │   • Optional Google Search       │             │     • Deduplication & labels     │
                            └────────────────┬─────────────────┘             └──────────────────────────────────┘
                                             │ On missing key / quota / timeout / network error
                                             ▼
                            ┌──────────────────────────────────┐
                            │   Deterministic Fallback Engine  │
                            │   (backend/fallback_engine.py)   │
                            └──────────────────────────────────┘
```

---

## How Gemini Is Used & How External Data Is Handled

1. **Primary Source of Truth**: Only the pasted client request is treated as confirmed client scope.
2. **Gemini Reasoning (`GEMINI_MODEL`)**: Uses `gemini-4-hydrogen` by default via `client.interactions.create(...)` with `store=False` and structured JSON schema enforcement (`GeminiExtractionOutput`).
3. **Optional Web Research**: Disabled by default per request. When explicitly toggled on by the user (and `ENABLE_WEB_RESEARCH=true`), Gemini may execute Google Search grounding. Retrieved sources are parsed from `url_citation` annotations and displayed in a dedicated **External references** section (`External Reference`) with source title, URL, cited snippet, and retrieval timestamp—never silently merged into confirmed client requirements.
4. **Validation & Fallback**: Every Gemini response is checked by `backend/validator.py`. Any confirmed requirement lacking a real substring match in the original request or introducing unstated tech stacks/budgets/deadlines is automatically downgraded to `Pending Decisions` or `Unclear Statements`. If Gemini is unavailable, `backend/fallback_engine.py` runs transparently and labels the output `Fallback Engine`.

---

## Environment Configuration

Copy `.env.example` to `.env` for local development (never commit `.env`):

```env
GEMINI_API_KEY=your_key_here
GEMINI_MODEL=gemini-4-hydrogen
GEMINI_THINKING_LEVEL=medium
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
   - **Start Command**: `gunicorn backend.app:app --bind 0.0.0.0:$PORT --timeout 120 --workers 2 --threads 2`
   - **Health Check Path**: `/api/health`
4. Under **Environment → Environment Variables** in Render, add:
   - `GEMINI_API_KEY`: `<your Google AI Studio Gemini API key>` (secret)
   - `GEMINI_MODEL`: `gemini-4-hydrogen`
   - `GEMINI_THINKING_LEVEL`: `medium`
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
