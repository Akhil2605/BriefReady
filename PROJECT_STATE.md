# BriefReady — Project State

**Product:** BriefReady ("Make the unknown visible before work begins.")  
**Competition:** CodeCrafters India 2026 — Round 2  
**Last Updated:** 2026-12-05

---

## Milestone Status

| Milestone | Status | Summary |
|---|---|---|
| 1. Project Foundation | Completed | Created project layout, `.gitignore`, `.env.example`, Python `.venv` (`google-genai 3.7.0`, Flask 3.1.3, Pydantic 2.14.4), React 19 + TypeScript + Vite + Tailwind CSS v4 frontend. |
| 2. Gemini Integration | Completed | Upgraded `backend/gemini_service.py` to `gemini-3.5-flash-lite` (`thinking_level=low`, `max_output_tokens=6144`, slim `SlimGeminiExtractionOutput` schema, `stream=True`, 45s timeout, `store=False`), added `_TopLevelJsonFieldScanner` progressive SSE streaming, explicit error status propagation, and automatic `google_search` with 5-minute 429 cooldown circuit breaker. |
| 3. Core BriefReady Analysis | Completed | Implemented `ConfirmedRequirement`, `UnclearStatement`, `MissingInformation`, `PendingDecision`, `ProjectRisk`, `EvidenceItem` span offsets, and optional `ExternalReference` citations. |
| 4. Editable Results | Completed | Built 13-field `ProjectBriefEditor` with edit preservation and per-section `/api/regenerate-section`, interactive `DeliverablesChecklist` (check/add/edit/delete/progress/copy), and prioritized `ClarificationQuestions` (Critical/Important/Optional, edit/delete/add/copy individual & copy all). |
| 5. Validation & Reliability | Completed | Hardened `backend/validator.py` with unstated industry-vertical guard (`_INDUSTRY_VERTICAL_TERMS`) and `validate_partial_confirmed`; removed `"clothing"` assumptions from `backend/fallback_engine.py` for industry-neutral triage; preserved explicit API failures with Retry and user-triggered `use_fallback` support. |
| 6. Design & Responsiveness | Completed | Applied Modern Digital Indigo & Violet palette via CSS custom properties, progressive SSE findings stream preview, clean plain-text evidence viewer at rest (highlights only on click), cleaned up technical badge copy, and `sloplint.mjs` (`0 FAIL, 1 WARN, 2 WAIVED`). |
| 7. Deployment Preparation | Ready for Deploy | Production `render.yaml`, `Procfile`, `requirements.txt`, and built `frontend/dist` SPA verified locally via Flask. Public GitHub push and Render deploy require repository remote and Render account authorization. |

---

## Features Implemented

- **Landing & Workspace Entry:** Hero with primary `"Start Reviewing"` and `"Load Sample Request"` actions plus clean preview sample request.
- **Request Analyzer:** Multiline input with character counter (`0 / 12,000`), sample loader, clear/reset control, empty/short/overlong validation, duplicate-submit guard, live SSE progress indicator, progressive streamed findings panel, and explicit error alerts with Retry and Basic Offline Review options.
- **Evidence Traceability:** Unmodified original request displayed cleanly without default highlights; clicking any confirmed quotation or unclear phrase highlights its exact span in the source text.
- **Editable Project Brief (13 sections):** Project title, overview, objective, target audience, confirmed requirements, required pages/modules, feature requirements, technical requirements, deliverables, timeline, constraints/dependencies, acceptance criteria, and pending decisions. Absent fields default to `"Not specified"` and are marked `Unresolved`.
- **Interactive Deliverables & Questions:** Add, edit, toggle, delete, track completion progress, and copy formatted outputs to clipboard with accessible toast feedback.
- **Privacy & Safety:** Stateless in-memory handling, `store=False` on Gemini Interactions calls, client text excluded from server logs, native `<dialog>` confirmation before clearing workspace.

---

## Tests Executed & Observed Results

1. **Automated Backend Test Suite (`pytest -v tests/`):**
   - `15 passed in 4.31s` across `tests/test_api.py`, `tests/test_fallback.py`, and `tests/test_validator.py`.
   - Covers `/api/health` secret protection, empty/overlong input rejection, explicit timeout/error propagation (no silent conversion to fallback), `use_fallback=True` offline mode, `/api/analyze/stream` SSE event ordering, `_TopLevelJsonFieldScanner` progressive parsing, `/api/regenerate-section`, verbatim span matching, unstated industry/tech/timeline downgrading, and all 5 Section 6 fallback benchmark prompts.
2. **Live Gemini Streaming Verification (`gemini-3.5-flash-lite`, `thinking_level=low`):**
   - **Prompt 1 (`"Create an e-commerce website."`):** `8.91s`, 10 stages, 9 partial updates, `engine=gemini`, confirmed `"Create an e-commerce website"` (quote `"Create an e-commerce website."`), zero `"clothing"` or `"apparel"` assumptions anywhere in payload, 4 domain-appropriate missing items, 7 unresolved brief fields.
   - **Prompt 2 (`"Create an online clothing store with customer login and UPI payments."`):** `13.31s`, confirmed clothing store + customer login + UPI payments with exact quotes; Google Search triggered at `12.48s`, hit tier `429` cleanly in ~0.8s, activated 5m cooldown, and completed full analysis cleanly.
   - **Prompt 3 (`"Build a hospital management system with doctor and patient dashboards."`):** `5.12s`, confirmed hospital management system + doctor and patient dashboards, identified healthcare auth/roles/compliance/integration gaps.
   - **Prompt 4 (`"Develop a student attendance management application using Python and SQLite."`):** `8.05s`, confirmed student attendance management application + Python and SQLite with exact quotes, identified user roles/reporting/deployment gaps.
   - **Prompt 5 (`"Create a website."`):** `6.12s`, confirmed `"Create a website"` (`"Create a website."`), 3 missing areas, 7 unresolved brief fields.
3. **Frontend Build & Static Audit:**
   - `tsc && vite build`: passed (`dist/index.html` `0.96 kB`, CSS `23.11 kB`, JS `290.34 kB`).
   - Hallmark `sloplint.mjs --genre modern-minimal --scope app`: `0 FAIL, 1 WARN, 2 WAIVED` across 15 files.

---

## Important Source Files

- `backend/app.py` — Flask API (`/api/health`, `/api/analyze`, `/api/analyze/stream`, `/api/regenerate-section`) and production SPA serving.
- `backend/config.py` — Environment configuration (`gemini-3.5-flash-lite`, `low` thinking default) and deprecated model substitution.
- `backend/schemas.py` — Pydantic v2 contracts including slim Gemini extraction schema (`SlimGeminiExtractionOutput`), hydration, and API contracts.
- `backend/gemini_service.py` — Streaming Google GenAI Interactions API integration (`analyze_request_stream`), incremental JSON parser, error classifier, 429 search circuit breaker, and repair pass.
- `backend/validator.py` — Rule-based evidence verification, industry-neutrality & ungrounded assumption downgrading, progressive partial validation, deduplication, and brief sanitization.
- `backend/fallback_engine.py` — Industry-neutral deterministic analyzer fallback (`offline-fallback`).
- `frontend/src/api/client.ts` — SSE stream reader (`analyzeClientRequestStream`) and structured API client error metadata.
- `frontend/src/App.tsx` — Root workspace state orchestration, progressive findings render, and retry/offline review flow.
- `frontend/src/index.css` — Design tokens and responsive accessible styles.
- `frontend/src/components/*` — `Header`, `LandingIntro`, `RequestAnalyzer`, `EvidenceViewer`, `AnalysisResults`, `ProjectBriefEditor`, `DeliverablesChecklist`, `ClarificationQuestions`, `ConfirmDialog`, `ToastRegion`, `Footer`.

---

## Environment Variables

- `GEMINI_API_KEY` (required for live Gemini AI; never commit)
- `GEMINI_MODEL` (default: `gemini-3.5-flash-lite`)
- `GEMINI_THINKING_LEVEL` (default: `low`; supports `minimal`, `low`, `medium`, `high`, `xhigh`)
- `FLASK_ENV` (`development` locally, `production` on Render)
- `PORT` (default: `5000`; injected by Render)
- `ENABLE_WEB_RESEARCH` (`true` or `false`; runs behind the scenes when technical context helps)

---

## Known Limitations & Remaining Tasks

- **Google Search Grounding Tier Quota:** On free-tier API keys where `google_search` returns HTTP `429`, external web research gracefully degrades to core Gemini analysis without external URL citations (`web_research_used=False`). Paid-tier keys with search quota enabled will populate `external_references`.
- **Public Deployment Pending Remote Push:** `render.yaml` and `Procfile` are configured and locally verified with the built React bundle, but pushing to a public GitHub repository and creating the Render web service requires user authentication and target repo URL.
