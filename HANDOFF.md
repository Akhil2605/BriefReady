# BriefReady — Developer & Deployment Handoff

## Current Architecture Summary

BriefReady uses a single-service-capable React + Flask architecture:
- During local development, Vite (`frontend/` on port `5173`) proxies `/api/*` to Flask (`backend/app.py` on port `5000`).
- In production (and when `frontend/dist` is built locally), Flask directly serves `frontend/dist` alongside `/api/health`, `/api/analyze`, `/api/analyze/stream` (SSE), `/api/workflows/generate` (enforcing strict graph validation and returning HTTP `422 WORKFLOW_VALIDATION_FAILED` on invalid AI graphs), `/api/apply-reply`, and `/api/regenerate-section`. (Evidence-linked offset fields `start_offset`, `end_offset`, `evidence_verified`, `status`, and deterministic `readiness` score are included additively in `/api/analyze` and `/api/analyze/stream` responses.)
- Workflow state, manual edits, `"User added"` nodes, and saved snapshots are stored strictly in browser `localStorage` keyed by SHA-256 of the analyzed scope (never persisted on the server) and cleared via `"Delete saved workflow"`.
- Client-facing project journey guidance (`HowBriefReadyWorks.tsx`, `workflowStages.ts`) and pure-frontend specification downloads (`briefExport.ts` for PDF/DOCX) operate dynamically from live analysis state with zero technical architecture jargon; internal stack architecture is isolated in `TechnicalArchitectureSection.tsx` (`Technical Architecture`).

---

## Security & Secret Handling Checklist

1. `.env` is listed in `.gitignore` and must never be committed or shared.
2. `.env.example` contains only placeholder values (`GEMINI_API_KEY=your_key_here`).
3. `GEMINI_API_KEY` is read strictly on the backend (`backend/config.py`) and is never included in `/api/health`, error payloads, or frontend bundles.
4. Client request text is never persisted to disk or written to application logs. Gemini calls explicitly specify `store=False`.

---

## Deploying to GitHub & Render (Step-by-Step)

### 1. Push Source Repository to GitHub

From `d:\BRIEFREADY`:

```bash
git status            # Confirm .env is NOT listed as untracked/staged
git remote add origin https://github.com/<your-username>/briefready.git
git branch -M main
git push -u origin main
```

### 2. Deploy on Render

1. Log in to [Render](https://render.com) and choose **New → Blueprint** (or **New → Web Service**) connected to your GitHub repository.
2. Render automatically reads `render.yaml`:
   - **Build Command:** `cd frontend && npm ci && npm run build && cd .. && pip install -r requirements.txt`
   - **Start Command:** `gunicorn backend.app:app --bind 0.0.0.0:$PORT --timeout 120 --workers 2 --threads 4`
   - **Health Check Path:** `/api/health`
3. Under **Environment → Environment Variables**, add:
   - `GEMINI_API_KEY`: your Google AI Studio key (marked Secret)
   - `GEMINI_MODEL`: `gemini-3.5-flash-lite`
   - `GEMINI_THINKING_LEVEL`: `low`
   - `FLASK_ENV`: `production`
   - `ENABLE_WEB_RESEARCH`: `true`
4. Deploy and open `<your-render-url>/api/health` to confirm:
   - `"status": "ok"`
   - `"ai_configured": true`
   - `"model": "gemini-3.5-flash-lite"`
5. Open `<your-render-url>` in an incognito browser window and verify:
   - Analyze `"Build a modern website quickly. It should look attractive and be easy to use."`
   - Verify Confirmed/Unclear/Missing/Pending Decisions render with traced evidence quotes.
   - Edit a brief field, regenerate another section, toggle/add a deliverable, copy questions, and test on mobile viewport.

---

## Maintenance & Verification Commands

```bash
# Backend tests
.venv\Scripts\python.exe -m pytest -v tests/

# Frontend type-check & production build
cd frontend && npm run build && cd ..

# Local production-bundle run
.venv\Scripts\python.exe -m backend.app
```
