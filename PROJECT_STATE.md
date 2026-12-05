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
| 7. Workflow Visualization (Upgraded) | Completed | Upgraded `@xyflow/react` workflow workspace (`POST /api/workflows/generate`) with deterministic Python status inheritance (`Missing > Unclear > Assumed > Confirmed`), `source: "user"` `"User added"` exemption, strict backend graph validator (unique IDs, valid edges, real analysis refs, 1 start, >=1 end, zero orphans, exact 2 Yes/No decision edges, <=25 nodes; HTTP `422 WORKFLOW_VALIDATION_FAILED`), `decision` gated on `pending_decisions`, explicit button-only generation, SHA-256 analysis key caching, `@dagrejs/dagre` non-overlapping layout, solid/dashed/`?` status borders, title-only node faces + desktop inspector / `<768px` mobile bottom sheet with `"Show in request"`, `"Delete saved workflow"` + `localStorage` disclosure, and pure-white full-bounds SVG/PNG/PDF/JSON exports. |
| 8. Evidence-Linked Requirements (Phase 1) | Completed | Added Unicode/whitespace-normalized `find_evidence_span()` character offsets (`start_offset`, `end_offset`, `evidence_verified`), strict downgrade to `Assumed (AI Suggested)` (`evidence_verified=False`) without repairing missing quotes, shared `<StatusBadge />` (icon + text + token palette), plain React `<mark>` offset range merging, bidirectional click/Enter/Space scroll & focus jump, and `"Verified in request"` badge gating. |
| 9. Readiness Score, Ranked Questions & Reply Loop (Phase 2) | Completed | Added deterministic weighted `compute_readiness_score()` (`Critical=3`, `Important=2`, `Optional=1`, Confirmed default `2`; bands `0-39 Not ready`, `40-74 Needs clarification`, `75-100 Ready to plan`), `<ReadinessScoreBar />`, ranked deduplicated `<ClarificationQuestions />` with `"Resolves gap:"` tags, single-call `POST /api/apply-reply` + fallback engine, reply-quote/vagueness gating (`verify_reply_proposals()`), `<ClientReplyPanel />` Accept / Accept all verified UI preserving manual edits, and automatic workflow node status sync. |
| 10. User-Friendly Visual Workflow ("How BriefReady Works") | Completed | Added non-technical, vertically connected 7-stage interactive workflow (`HowBriefReadyWorks.tsx`, `workflowStages.ts`) with dynamic status badges (`Not Started`, `In Progress`, `Awaiting Information`, `Completed`, `Needs Attention`), Stage 3 green/amber/red status breakdown, Stage 5 clarification feedback loop (`Client Answers -> Updated Requirements -> Re-analysis -> Updated Project Plan`), highlighted Stage 6 10-topic Development-Ready Project Brief preview preserving `Pending` markers, pure-frontend Stage 7 PDF & Word (`.docx`) downloads + handoff completion tracking (`briefExport.ts`), smooth scroll-and-focus stage links (`scrollNavigation.ts`), and cleanly separated `TechnicalArchitectureSection.tsx` for developers/administrators. |
| 11. Deployment Preparation | Ready for Deploy | Production `render.yaml`, `Procfile`, `requirements.txt`, and built `frontend/dist` SPA verified locally via Flask. Public GitHub push and Render deploy require repository remote and Render account authorization. |

---

## Features Implemented

- **Landing & Workspace Entry:** Hero with primary `"Start Reviewing"` and `"Load Sample Request"` actions plus clean preview sample request.
- **Request Analyzer:** Multiline input with character counter (`0 / 12,000`), sample loader, clear/reset control, empty/short/overlong validation, duplicate-submit guard, live SSE progress indicator, progressive streamed findings panel, and explicit error alerts with Retry and Basic Offline Review options.
- **Evidence Traceability (Feature 1):** Unmodified original request rendered as plain React text nodes + `<mark>` segments with merged overlapping offsets (`dangerouslySetInnerHTML` never used); bidirectional click/<kbd>Enter</kbd>/<kbd>Space</kbd> scroll & focus linking between findings and original request phrases, `"Verified in request"` gated strictly on `evidence_verified=true`, and unified semantic `<StatusBadge />` icons + text labels.
- **Readiness Score, Ranked Questions & Client Reply Loop (Feature 2):** Deterministic weighted readiness score bar (`X of Y details confirmed`, `%`, `Not ready` / `Needs clarification` / `Ready to plan`), deduplicated questions sorted `Critical > Important > Optional` with `"Resolves gap:"` pills, stateless `"Paste client's reply"` / `"Apply reply"` verification (`POST /api/apply-reply`) with before/after diff review and explicit Accept / Accept all verified preserving manual brief edits and syncing workflow node statuses.
- **Editable Project Brief (13 sections):** Project title, overview, objective, target audience, confirmed requirements, required pages/modules, feature requirements, technical requirements, deliverables, timeline, constraints/dependencies, acceptance criteria, and pending decisions. Absent fields default to `"Not specified"` and are marked `Unresolved`.
- **Interactive Deliverables & Questions:** Add, edit, toggle, delete, track completion progress, and copy formatted outputs to clipboard with accessible toast feedback.
- **User-Friendly Visual Workflow ("How BriefReady Works"):** Vertically connected 7-stage flowchart (`Submit Idea -> Understand Requirements -> Review Requirements -> Answer Questions -> Refine Project Plan -> Get Project Brief -> Share With Developers`) using plain non-technical language, dynamic progress badges derived strictly from real analysis/reply/export state, interactive stage navigation with scroll+focus management, nested green/amber/red status cards, Stage 5 feedback loop, highlighted 10-part Stage 6 specification brief, Stage 7 working PDF & Word (`.docx`) downloads + developer handoff copy, and a separate collapsible `"Technical Architecture"` panel for developers/administrators.
- **Interactive Workflow Visualization:** Lazy-loaded React Flow + `@dagrejs/dagre` workspace (`Project Flow Diagrams` tab) generated only on explicit button click (`Generate Workflow`) and cached in browser `localStorage` by SHA-256 of the analyzed scope; supports only evidence-backed categories (`Decision Gates` gated strictly on `pending_decisions`), Python-computed inherited node statuses (`Missing > Unclear > Assumed > Confirmed`) with solid/dashed/`?` visual markers, `"User added"` custom nodes (`source: "user"`) preserved across regeneration, title-only nodes paired with desktop side inspector / `<768px` mobile bottom sheet showing resolved requirements and `"Show in request"` evidence highlighting, `"Delete saved workflow"` + storage disclosure, strict backend graph validation (`<=25` nodes, `1` start, `>=1` end, zero orphans, `Yes`/`No` decision pairs), and pure-white full-bounds PNG/SVG/PDF/JSON downloads.
- **Privacy & Safety:** Stateless in-memory handling, `store=False` on Gemini Interactions calls, client text excluded from server logs, native `<dialog>` confirmation before clearing workspace.

---

## Tests Executed & Observed Results

1. **Automated Backend Test Suite (`pytest -v tests/`):**
   - `29 passed` across `tests/test_api.py`, `tests/test_fallback.py`, `tests/test_readiness_reply.py`, `tests/test_validator.py`, and `tests/test_workflows.py`.
   - Covers `/api/health`, `/api/analyze`, `/api/analyze/stream`, Feature 1 evidence offsets, Feature 2 readiness & reply loop, workflow status inheritance priority + `source="user"` exemption, strict graph validator rejection cases (duplicate ID, dangling edge, 1-branch decision, unreferenced node, `>25` nodes, orphan node), unreferenced AI node dropping, `decision` gated on `pending_decisions`, HTTP `422 WORKFLOW_VALIDATION_FAILED`, mocked single-call counter, and zero image-generation APIs.
2. **Frontend Build, Utility Verification & Static Audit:**
   - `tsc && vite build`: passed (`index` JS + `HowBriefReadyWorks` + `TechnicalArchitectureSection` + `WorkflowPanel`).
   - `verify_journey.mjs` & Python CRC/XML verification: verified `deriveWorkflowStageStates()` transitions (`Not Started` -> `In Progress` -> `Awaiting Information` -> `Needs Attention` -> `Completed`), 10-topic brief output mapping, and valid OOXML `.docx` ZIP archive generation (`test_brief_export.docx`, clean `zipfile.testzip()` CRC check).
   - Hallmark `sloplint.mjs`: `0 FAIL, 0 WARN` across `src/index.css`, `src/components/HowBriefReadyWorks.tsx`, `src/components/TechnicalArchitectureSection.tsx`, `src/App.tsx`, and workflow modules.
3. **Live Browser E2E & Export Verification (`http://127.0.0.1:5000`, `gemini-3.5-flash-lite`):**
   - Verified pre-analysis Stage 1 `In Progress` / Stages 2–7 `Not Started` with Stage 1 request focus jump, zero bounding-box overlaps across all 7 `.br-journey-stage` cards and 6 `.br-journey-connector` SVG arrows, zero technical jargon inside `#how-briefready-works`, and separate `"Technical Architecture"` panel cleanly below.
   - Verified post-analysis live statuses (`Completed` on Stages 1–3, green/amber/red Stage 3 breakdown, `Awaiting Information` on Stage 4, clarification loop + `"Clarify Open Items"` on Stage 5, highlighted 10-topic Stage 6 with `Pending`/`Ready` markers), interactive navigation into Findings/Questions/Brief, Readiness update (`0% -> 42%`) after accepting client reply proposals transitioning Stage 5 to `In Progress`, Stage 7 working downloads (`briefready-project-specification.pdf` `192,534` bytes `%PDF-1.4` and `briefready-project-specification.docx` `7,896` bytes OOXML ZIP) transitioning Stage 7 to `Completed`, and responsive stacking at `360x800` with `0` horizontal overflow, `0` console errors, and `0` HTTP `>= 400` responses.

---

## Important Source Files

- `backend/app.py` — Flask API (`/api/health`, `/api/analyze`, `/api/analyze/stream`, `/api/workflows/generate`, `/api/regenerate-section`) and production SPA serving.
- `backend/config.py` — Environment configuration (`gemini-3.5-flash-lite`, `low` thinking default) and deprecated model substitution.
- `backend/schemas.py` — Pydantic v2 contracts including `SlimGeminiExtractionOutput`, `SlimWorkflowsOutput`, and workflow API contracts.
- `backend/gemini_service.py` — Streaming Google GenAI Interactions API integration (`analyze_request_stream`, `generate_workflows`), incremental JSON parser, error classifier, 429 search circuit breaker, and repair pass.
- `backend/validator.py` — Rule-based evidence verification, industry-neutrality & ungrounded assumption downgrading, progressive partial validation, deduplication, and brief sanitization.
- `backend/workflow_engine.py` — Workflow category support detection (`decision` gated on `pending_decisions`), Python status inheritance (`Missing > Unclear > Assumed > Confirmed`), strict graph validator (`validate_workflow_graph`, `WorkflowValidationError`), and grounded fallback builder.
- `backend/fallback_engine.py` — Industry-neutral deterministic analyzer fallback (`offline-fallback`).
- `frontend/src/api/client.ts` — SSE stream reader (`analyzeClientRequestStream`), `generateWorkflows`, and structured API client error metadata.
- `frontend/src/types/workflow.ts` — Frontend workflow graph, `WorkflowNodeSource`, category, and cache interfaces.
- `frontend/src/utils/workflowLayout.ts` — Pure-JS SHA-256 analysis cache key (`buildWorkflowCacheKey`), `@dagrejs/dagre` non-overlapping DAG layout, dependency derivation, `localStorage` workflow + explicit save-snapshot persistence, and `source: "user"` / edited-node merge helper.
- `frontend/src/utils/workflowExport.ts` — Pure frontend vector SVG builder, HTML5 Canvas 2x PNG rasterizer, standalone PDF 1.4 writer, and JSON exporter on pure-white full graph bounds.
- `frontend/src/utils/briefExport.ts` — Pure-frontend multi-page project specification PDF (`%PDF-1.4`) and OOXML Word (`.docx`) ZIP archive exporter cleanly preserving pending markers.
- `frontend/src/utils/workflowStages.ts` & `frontend/src/utils/scrollNavigation.ts` — Deterministic 7-stage workflow progress/brief mapping engine and scroll-completion focus navigation helper.
- `frontend/src/utils/readiness.ts` — Deterministic client readiness scoring mirror, ranked deduplicated questions helper, and priority-aware workflow node status propagation.
- `frontend/src/components/HowBriefReadyWorks.tsx` & `frontend/src/components/TechnicalArchitectureSection.tsx` — Client-friendly 7-stage vertical interactive flowchart and cleanly separated developer `"Technical Architecture"` panel.
- `frontend/src/components/WorkflowNodes.tsx` & `WorkflowPanel.tsx` — React Flow title-only nodes with solid/dashed/`?` status markers, `"User added"` badges, explicit `Generate Workflow` / `Delete saved workflow` controls, `localStorage` disclosure, desktop inspector / `<768px` mobile bottom sheet (`role="dialog"`), resolved requirement text + `"Show in request"` linking, and export buttons.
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
