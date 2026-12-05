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
| 6. Design & Responsiveness | Completed | Applied Modern Digital Indigo & Violet palette via CSS custom properties, progressive SSE findings stream preview, clean plain-text evidence viewer at rest (highlights only on click), cleaned up technical badge copy, and `sloplint.mjs` (`0 FAIL, 3 WARN, 2 WAIVED`). |
| 7. Workflow Visualization | Completed | Built interactive `@xyflow/react` workflow workspace (`POST /api/workflows/generate`), lazy-loaded with `React.lazy`, supporting 5 grounded categories (`Project Lifecycle`, `User Journey`, `Business Process`, `Development`, `Decision Gates`), Start/End pills, Process nodes, SVG Diamond decision nodes with `Yes`/`No` connectors, full node/edge editor + `localStorage` cache (preserving manual edits on regenerate), and pure-frontend SVG, PNG, PDF, and JSON exports. |
| 8. Evidence-Linked Requirements (Phase 1) | Completed | Added Unicode/whitespace-normalized `find_evidence_span()` character offsets (`start_offset`, `end_offset`, `evidence_verified`), strict downgrade to `Assumed (AI Suggested)` (`evidence_verified=False`) without repairing missing quotes, shared `<StatusBadge />` (icon + text + token palette), plain React `<mark>` offset range merging, bidirectional click/Enter/Space scroll & focus jump, and `"Verified in request"` badge gating. |
| 9. Readiness Score, Ranked Questions & Reply Loop (Phase 2) | Completed | Added deterministic weighted `compute_readiness_score()` (`Critical=3`, `Important=2`, `Optional=1`, Confirmed default `2`; bands `0-39 Not ready`, `40-74 Needs clarification`, `75-100 Ready to plan`), `<ReadinessScoreBar />`, ranked deduplicated `<ClarificationQuestions />` with `"Resolves gap:"` tags, single-call `POST /api/apply-reply` + fallback engine, reply-quote/vagueness gating (`verify_reply_proposals()`), `<ClientReplyPanel />` Accept / Accept all verified UI preserving manual edits, and automatic workflow node status sync. |
| 10. Deployment Preparation | Ready for Deploy | Production `render.yaml`, `Procfile`, `requirements.txt`, and built `frontend/dist` SPA verified locally via Flask. Public GitHub push and Render deploy require repository remote and Render account authorization. |

---

## Features Implemented

- **Landing & Workspace Entry:** Hero with primary `"Start Reviewing"` and `"Load Sample Request"` actions plus clean preview sample request.
- **Request Analyzer:** Multiline input with character counter (`0 / 12,000`), sample loader, clear/reset control, empty/short/overlong validation, duplicate-submit guard, live SSE progress indicator, progressive streamed findings panel, and explicit error alerts with Retry and Basic Offline Review options.
- **Evidence Traceability (Feature 1):** Unmodified original request rendered as plain React text nodes + `<mark>` segments with merged overlapping offsets (`dangerouslySetInnerHTML` never used); bidirectional click/<kbd>Enter</kbd>/<kbd>Space</kbd> scroll & focus linking between findings and original request phrases, `"Verified in request"` gated strictly on `evidence_verified=true`, and unified semantic `<StatusBadge />` icons + text labels.
- **Readiness Score, Ranked Questions & Client Reply Loop (Feature 2):** Deterministic weighted readiness score bar (`X of Y details confirmed`, `%`, `Not ready` / `Needs clarification` / `Ready to plan`), deduplicated questions sorted `Critical > Important > Optional` with `"Resolves gap:"` pills, stateless `"Paste client's reply"` / `"Apply reply"` verification (`POST /api/apply-reply`) with before/after diff review and explicit Accept / Accept all verified preserving manual brief edits and syncing workflow node statuses.
- **Editable Project Brief (13 sections):** Project title, overview, objective, target audience, confirmed requirements, required pages/modules, feature requirements, technical requirements, deliverables, timeline, constraints/dependencies, acceptance criteria, and pending decisions. Absent fields default to `"Not specified"` and are marked `Unresolved`.
- **Interactive Deliverables & Questions:** Add, edit, toggle, delete, track completion progress, and copy formatted outputs to clipboard with accessible toast feedback.
- **Interactive Workflow Visualization:** Lazy-loaded React Flow workspace (`Workflows` tab) generating only categories supported by available project facts (`Project Lifecycle`, `User Journey`, `Business Process`, `Development`, `Decision Gates`) from existing analysis data, supporting zoom/pan/fit/reset, node & edge editing, adding/removing/connecting/disconnecting, `localStorage` persistence with custom-edit preservation on regeneration, and pure-frontend PNG, SVG, PDF, and JSON downloads (no image-generation APIs).
- **Privacy & Safety:** Stateless in-memory handling, `store=False` on Gemini Interactions calls, client text excluded from server logs, native `<dialog>` confirmation before clearing workspace.

---

## Tests Executed & Observed Results

1. **Automated Backend Test Suite (`pytest -v tests/`):**
   - `27 passed in 1.32s` across `tests/test_api.py`, `tests/test_fallback.py`, `tests/test_readiness_reply.py`, `tests/test_validator.py`, and `tests/test_workflows.py`.
   - Covers `/api/health` secret protection, empty/overlong input rejection, explicit timeout/error propagation, `use_fallback=True` offline mode, `/api/analyze/stream` SSE ordering, Unicode/whitespace-normalized offset matching & overlapping spans, unverified quote downgrade to `Assumed` without repair, mocked Gemini call counts (1 call on analyze, 1 call on apply-reply), deterministic readiness weights/bands/empty input, reply quote verification & vague-answer preservation, 80-char title / 500-char description / non-English stress offsets, and workflow grounding.
2. **Live Gemini Streaming & Workflow Verification (`gemini-3.5-flash-lite`, `thinking_level=low`):**
   - **Core Request Streaming (Prompts 1–5):** Completed in `5.12s`–`13.31s` across all 5 Section 6 prompts (`Create an e-commerce website.` -> zero clothing assumptions; hospital & student attendance apps grounded verbatim).
   - **Workflow Generation (`generate_workflows`):** `"Create an online clothing store with customer login and UPI payments."` (`8.98s`, 5 workflows); `"Create a website."` (`4.65s`, 2 supported workflows only: `project_lifecycle`, `decision`; `Validation notes: []`).
3. **Frontend Build & Static Audit:**
   - `tsc && vite build`: passed in `4.85s` (`dist/index.html` `0.96 kB`, core `index` JS `321.58 kB` / `93.27 kB` gzip, lazy `WorkflowPanel` JS `294.03 kB` / `98.06 kB` gzip).
   - Hallmark `sloplint.mjs --genre modern-minimal --scope app`: `0 FAIL, 6 WARN, 2 WAIVED` across 20 files.
4. **Live Browser E2E & Responsive No-Overlap QA (`http://127.0.0.1:5000`):**
   - Tested mixed-script (`हिंदी` + `Español`) 165-char request, verified bidirectional `<mark>` click + <kbd>Enter</kbd> focus, `"Verified in request"` offset chips, readiness score transition (`38% Not ready` -> `68% Needs clarification`), reply proposal verification (keeping vague `"nice and modern"` at `Unclear`), `"Accept all verified"` keeping manual Project Title edit, workflow node upgrading (`Missing` -> `Confirmed (Client Provided)`) with 0 extra workflow calls, `0` overlap/horizontal overflow across `1280x800`, `768x1024`, and `360x800`, `0` console errors, and `0` HTTP `>= 400` responses.

---

## Important Source Files

- `backend/app.py` — Flask API (`/api/health`, `/api/analyze`, `/api/analyze/stream`, `/api/workflows/generate`, `/api/regenerate-section`) and production SPA serving.
- `backend/config.py` — Environment configuration (`gemini-3.5-flash-lite`, `low` thinking default) and deprecated model substitution.
- `backend/schemas.py` — Pydantic v2 contracts including `SlimGeminiExtractionOutput`, `SlimWorkflowsOutput`, and workflow API contracts.
- `backend/gemini_service.py` — Streaming Google GenAI Interactions API integration (`analyze_request_stream`, `generate_workflows`), incremental JSON parser, error classifier, 429 search circuit breaker, and repair pass.
- `backend/validator.py` — Rule-based evidence verification, industry-neutrality & ungrounded assumption downgrading, progressive partial validation, deduplication, and brief sanitization.
- `backend/workflow_engine.py` — Workflow category support detection, validation, and industry-neutral deterministic workflow builder.
- `backend/fallback_engine.py` — Industry-neutral deterministic analyzer fallback (`offline-fallback`).
- `frontend/src/api/client.ts` — SSE stream reader (`analyzeClientRequestStream`), `generateWorkflows`, and structured API client error metadata.
- `frontend/src/types/workflow.ts` — Frontend workflow graph, category, and cache interfaces.
- `frontend/src/utils/workflowLayout.ts` — Longest-path DAG layout, dependency derivation, `localStorage` workflow persistence, and manual-edit merge helper.
- `frontend/src/utils/workflowExport.ts` — Pure frontend vector SVG builder, HTML5 Canvas 2x PNG rasterizer, standalone PDF 1.4 writer, and JSON exporter.
- `frontend/src/utils/readiness.ts` — Deterministic client readiness scoring mirror, ranked deduplicated questions helper, and workflow node status propagation.
- `frontend/src/components/WorkflowNodes.tsx` & `WorkflowPanel.tsx` — React Flow custom terminal/process/diamond nodes, category tabs, canvas controls, node/edge inspector, and export controls.
- `frontend/src/components/StatusBadge.tsx`, `ReadinessScoreBar.tsx`, `ClientReplyPanel.tsx` — Accessible status pills (icon + label), deterministic readiness gauge, and stateless client reply verification diff review.
- `frontend/src/App.tsx` — Root workspace state orchestration, lazy workflow chunk loading/caching, progressive findings render, reply acceptance + workflow sync, and retry/offline review flow.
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
