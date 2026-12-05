"""Gemini Interactions API service for BriefReady.

Optimizations:
- Fast default model (`gemini-3.5-flash-lite`, `thinking_level="low"`) with
  configurable `GEMINI_MODEL` and `GEMINI_THINKING_LEVEL`.
- Streamlined structured JSON schema (`SlimGeminiExtractionOutput`) eliminating
  redundant IDs, duplicated brief summaries, and bloated grammar states.
- Real-time streaming (`stream=True`) with progressive top-level JSON parsing so
  completed sections stream to the UI immediately.
- Automatic bounded Google Search enrichment when external technical standards
  or integrations benefit, with a 5-minute rate-limit circuit breaker so search
  quota errors never stall or fail core requirement analysis.
"""

from __future__ import annotations

import copy
import json
import logging
import re
import time
from datetime import datetime, timezone
from typing import Any, Iterator

from google import genai

from backend.config import AppConfig
from backend.schemas import (
    BRIEF_SECTION_KEYS,
    AnalysisResult,
    ConfirmedRequirement,
    ExternalReference,
    MissingInformation,
    PendingDecision,
    RegeneratedSectionOutput,
    RegenerateSectionRequest,
    SlimBriefDraft,
    SlimClientQuestion,
    SlimConfirmedRequirement,
    SlimDeliverableItem,
    SlimGeminiExtractionOutput,
    SlimMissingInformation,
    SlimPendingDecision,
    SlimProjectRisk,
    SlimUnclearStatement,
    ApplyReplyRequest,
    SlimReplyEvaluationOutput,
    SlimWorkflowsOutput,
    UnclearStatement,
    WorkflowCategoryId,
    WorkflowGenerationRequest,
    WorkflowGenerationResponse,
)
from backend.validator import validate_and_build_result, validate_partial_confirmed
from backend.workflow_engine import (
    WorkflowValidationError,
    detect_supported_categories,
    hydrate_and_validate_workflows,
)

logger = logging.getLogger("briefready.gemini")

_SYSTEM_INSTRUCTION = """You are BriefReady, a requirement-analysis assistant.
Core rule: NEVER turn assumptions into confirmed requirements.

Rules for every field:
1. confirmed_requirements: ONLY requirements explicitly stated in the request.
   - Copy `evidence_quote` as an EXACT verbatim substring from the request.
   - Subjective quality words alone ("modern", "quick", "attractive", "easy") belong in unclear_statements, NOT here.
   - NEVER assume an industry or product category (e.g. never mention clothing/apparel for a generic e-commerce request), tech stack, deadline, or pages unless explicitly written by the client.
2. unclear_statements: Vague, subjective, or ambiguous words/phrases needing measurable clarification.
3. missing_information: 3 to 5 domain-relevant missing details absent from the request. Keep recommendations industry-neutral unless the client stated an industry.
4. pending_decisions: 2 to 4 concrete client/delivery choices needing approval before work begins.
5. brief_draft: Concise factual fields; write "Not specified" for anything absent (never invent dates, budgets, or tech).
6. deliverables: 3 to 5 actionable deliverables tailored strictly to this request.
7. client_questions: 3 to 5 non-duplicate, prioritized (Critical/Important/Optional) questions directly addressing real gaps or unclear phrases.
8. project_risks: 2 to 4 concrete scope or delivery risks from the identified gaps.

Keep every text field to 1 concise sentence. Do not expose internal reasoning."""

_REGENERATE_INSTRUCTION = """You are BriefReady regenerating ONE specific section of an editable project brief.
Use ONLY facts present in the original client request and verified analysis context.
Never invent industries, timelines, budgets, technologies, or features not stated by the client.
Write "Not specified" when information is absent. Return concise ready-to-edit text."""

_WORKFLOW_INSTRUCTION = """You are BriefReady generating structured visual workflow graphs from EXISTING requirement analysis data.
Rules:
1. Generate workflows ONLY for the requested supported category IDs. Do NOT emit unsupported categories.
2. Stay 100% faithful to original_request and the provided confirmed/unclear/missing/pending items. NEVER invent industries, features, timelines, or technologies absent from the request.
3. Each workflow must contain 4 to 10 concise nodes (strictly at most 25) using types: "start", "process", "decision", "end", with unique node IDs.
4. Every workflow MUST have exact 1 "start" node, at least 1 "end" node, zero orphan/disconnected nodes, and all edges pointing only to existing, distinct node IDs (NEVER create self-loops where source == target).
5. Every "decision" node MUST have exact 2 outgoing edges: one with branch="yes" (label starting "Yes") and one with branch="no" (label starting "No").
6. EVERY node (including start and end) MUST reference at least one real item ID (e.g. req-1, unc-1, mis-1, dec-1) in requirement_refs and exact verbatim quotes from original_request in evidence_refs when available. Do NOT output status; status is computed by Python."""

_REPLY_INSTRUCTION = """You are BriefReady evaluating a CLIENT REPLY against open requirement items.
Rules:
1. Evaluate each listed open item (unclear, missing, or assumed) against CLIENT REPLY ONLY.
2. Copy `reply_quote` as an EXACT verbatim substring from CLIENT REPLY supporting your assessment, or "" if CLIENT REPLY does not address that item.
3. NEVER invent quotes or copy from original_request.
4. Set `proposed_status="confirmed"` ONLY if CLIENT REPLY gives a clear, concrete, measurable answer.
5. If CLIENT REPLY answers with vague adjectives or deferral ("modern", "fast", "soon", "maybe", "TBD"), set `proposed_status="unclear"`.
6. If CLIENT REPLY does not mention the item, keep its current status and set `reply_quote=""`."""

_RESEARCH_TRIGGER_RE = re.compile(
    r"\b(hipaa|fhir|hl7|gdpr|pci|pci-dss|soc\s*2|wcag|upi|razorpay|stripe|paypal|oauth|oidc|saml|sso|ehr|emr|api|compliance|regulatory|payment\s+gateway)\b",
    re.IGNORECASE,
)

# In-memory rate-limit circuit breaker for optional search (stores timestamp only, no user data).
_search_cooldown_until: float = 0.0


class GeminiServiceError(Exception):
    """Structured error classifying failures for clean REST/SSE error responses."""

    def __init__(self, code: str, message: str, *, status_code: int = 502, retryable: bool = False):
        super().__init__(message)
        self.code = code
        self.message = message
        self.status_code = status_code
        self.retryable = retryable


def _inline_json_schema(schema: dict[str, Any]) -> dict[str, Any]:
    """Resolve $defs/$ref inline and strip metadata keys without dropping 'title' properties."""
    defs = schema.get("$defs", {})

    def _resolve(node: Any, in_properties_map: bool = False) -> Any:
        if isinstance(node, list):
            return [_resolve(item, False) for item in node]
        if not isinstance(node, dict):
            return node
        if not in_properties_map and "$ref" in node:
            ref_path = str(node["$ref"])
            ref_name = ref_path.split("/")[-1]
            if ref_name in defs:
                merged = copy.deepcopy(defs[ref_name])
                for k, v in node.items():
                    if k != "$ref":
                        merged[k] = v
                return _resolve(merged, False)
        cleaned: dict[str, Any] = {}
        for k, v in node.items():
            if not in_properties_map and k in {"$defs", "$schema", "title", "default"}:
                continue
            cleaned[k] = _resolve(v, in_properties_map=(k == "properties" and not in_properties_map))
        return cleaned

    resolved = _resolve(schema, False)
    resolved.pop("$defs", None)
    return resolved


def _generation_config_for_model(model: str, level: str, max_tokens: int = 6144) -> dict[str, Any]:
    """Return a supported generation_config dict with bounded output tokens."""
    m = model.lower()
    cfg: dict[str, Any] = {"max_output_tokens": max_tokens}
    if "gemini-4-hydrogen" in m or "gemini-4-neon" in m:
        cfg["thinking_level"] = level if level in {"low", "medium", "high", "xhigh"} else "low"
    elif "gemini-4-carbon" in m or "gemini-4-argon" in m or "gemini-3.8" in m:
        cfg["thinking_level"] = (
            "high" if level == "xhigh" else (level if level in {"low", "medium", "high"} else "low")
        )
    elif "flash-lite" in m or "gemini-3.6" in m:
        cfg["thinking_level"] = (
            "high" if level == "xhigh" else (level if level in {"minimal", "low", "medium", "high"} else "low")
        )
    return cfg


def _extract_external_references(interaction: Any) -> list[ExternalReference]:
    """Extract verified url_citation annotations from Interactions API steps."""
    refs: list[ExternalReference] = []
    seen_urls: set[str] = set()
    now_iso = datetime.now(timezone.utc).isoformat()

    steps = getattr(interaction, "steps", None) or []
    for step in steps:
        if getattr(step, "type", None) != "model_output":
            continue
        for block in getattr(step, "content", None) or []:
            if getattr(block, "type", None) != "text":
                continue
            text = getattr(block, "text", "") or ""
            for ann in getattr(block, "annotations", None) or []:
                if getattr(ann, "type", None) != "url_citation":
                    continue
                url = (getattr(ann, "url", None) or "").strip()
                title = (getattr(ann, "title", None) or "").strip() or url
                if not url or url in seen_urls:
                    continue
                seen_urls.add(url)
                start = getattr(ann, "start_index", None)
                end = getattr(ann, "end_index", None)
                cited = ""
                if isinstance(start, int) and isinstance(end, int) and 0 <= start <= end <= len(text):
                    cited = text[start:end].strip()
                refs.append(
                    ExternalReference(
                        title=title,
                        url=url,
                        cited_text=cited,
                        retrieved_at=now_iso,
                        source_label="External Reference",
                    )
                )
    return refs


def _classify_api_error(exc: Exception) -> GeminiServiceError:
    """Translate SDK/HTTP exceptions into clean user-friendly messages without exposing secrets."""
    msg = str(exc)
    lower = msg.lower()
    code_attr = getattr(exc, "code", None) or getattr(exc, "status_code", None)

    if (
        code_attr in (401, 403)
        or "api key not valid" in lower
        or "permission_denied" in lower
        or "unauthorized" in lower
        or "unauthenticated" in lower
    ):
        return GeminiServiceError(
            "INVALID_API_KEY",
            "AI authentication failed. Check the server API key configuration or switch to basic offline review.",
            status_code=502,
            retryable=False,
        )
    if code_attr == 429 or "resource_exhausted" in lower or "quota" in lower or "rate limit" in lower or "too_many_requests" in lower:
        return GeminiServiceError(
            "QUOTA_EXCEEDED",
            "The AI service rate limit or quota was temporarily reached. Try again shortly or use basic offline review.",
            status_code=429,
            retryable=True,
        )
    if "timeout" in lower or "timed out" in lower or "deadline" in lower:
        return GeminiServiceError(
            "API_TIMEOUT",
            "The AI analysis took too long to respond and timed out. Retry the request or run a basic offline review.",
            status_code=504,
            retryable=True,
        )
    if "connection" in lower or "dns" in lower or "network" in lower or "name resolution" in lower or "ssl" in lower:
        return GeminiServiceError(
            "NETWORK_ERROR",
            "Unable to reach the AI service due to a network issue. Check connectivity and try again.",
            status_code=503,
            retryable=True,
        )
    return GeminiServiceError(
        "GEMINI_API_ERROR",
        "The AI service returned an unexpected error. Please retry or run a basic offline review.",
        status_code=502,
        retryable=True,
    )


def _strip_json_fences(raw_text: str) -> str:
    text = raw_text.strip()
    if text.startswith("```"):
        lines = text.splitlines()
        if lines and lines[0].startswith("```"):
            lines = lines[1:]
        if lines and lines[-1].strip() == "```":
            lines = lines[:-1]
        text = "\n".join(lines).strip()
    return text


class _TopLevelJsonFieldScanner:
    """Incrementally extracts completed top-level key/value pairs from a streamed JSON object."""

    def __init__(self) -> None:
        self._buf: list[str] = []
        self._cursor: int = 0
        self._in_root: bool = False
        self._depth: int = 0
        self._in_string: bool = False
        self._escape: bool = False
        self._state: str = "seek_root"  # seek_root | seek_key | read_key | seek_colon | seek_val | read_val | done
        self._key_chars: list[str] = []
        self._val_start: int = -1
        self._current_key: str = ""

    def feed(self, chunk: str) -> list[tuple[str, Any]]:
        if not chunk or self._state == "done":
            return []
        base_idx = len(self._buf)
        self._buf.extend(chunk)
        completed: list[tuple[str, Any]] = []

        for offset, ch in enumerate(chunk):
            pos = base_idx + offset

            if self._state == "seek_root":
                if ch == "{":
                    self._in_root = True
                    self._depth = 1
                    self._state = "seek_key"
                continue

            if self._state == "seek_key":
                if ch == '"':
                    self._key_chars = []
                    self._state = "read_key"
                elif ch == "}":
                    self._state = "done"
                continue

            if self._state == "read_key":
                if self._escape:
                    self._key_chars.append(ch)
                    self._escape = False
                elif ch == "\\":
                    self._escape = True
                elif ch == '"':
                    self._current_key = "".join(self._key_chars)
                    self._state = "seek_colon"
                else:
                    self._key_chars.append(ch)
                continue

            if self._state == "seek_colon":
                if ch == ":":
                    self._state = "seek_val"
                continue

            if self._state == "seek_val":
                if ch.isspace():
                    continue
                self._val_start = pos
                self._state = "read_val"
                # Fall through to process the first character of value.

            if self._state == "read_val":
                if self._in_string:
                    if self._escape:
                        self._escape = False
                    elif ch == "\\":
                        self._escape = True
                    elif ch == '"':
                        self._in_string = False
                else:
                    if ch == '"':
                        self._in_string = True
                    elif ch in "{[":
                        self._depth += 1
                    elif ch in "}]":
                        if self._depth == 1 and ch == "}":
                            raw_val = "".join(self._buf[self._val_start : pos]).strip()
                            self._emit_if_valid(completed, self._current_key, raw_val)
                            self._state = "done"
                            self._depth = 0
                            continue
                        self._depth -= 1
                    elif ch == "," and self._depth == 1:
                        raw_val = "".join(self._buf[self._val_start : pos]).strip()
                        self._emit_if_valid(completed, self._current_key, raw_val)
                        self._current_key = ""
                        self._val_start = -1
                        self._state = "seek_key"

        return completed

    @staticmethod
    def _emit_if_valid(out: list[tuple[str, Any]], key: str, raw_val: str) -> None:
        if not key or not raw_val:
            return
        try:
            out.append((key, json.loads(raw_val)))
        except json.JSONDecodeError:
            pass


class GeminiAnalyzerService:
    """Stateless wrapper around google-genai Interactions API with streaming support."""

    def __init__(self, config: AppConfig) -> None:
        self.config = config
        self._client: genai.Client | None = None
        self._search_client: genai.Client | None = None

    def _get_client(self) -> genai.Client:
        if not self.config.ai_configured:
            raise GeminiServiceError(
                "MISSING_API_KEY",
                "GEMINI_API_KEY is not configured on the backend.",
                status_code=503,
                retryable=False,
            )
        if self._client is None:
            self._client = genai.Client(
                api_key=self.config.gemini_api_key,
                http_options={
                    "timeout": 45000,
                    "retry_options": {
                        "attempts": 2,
                        "initial_delay": 0.4,
                        "max_delay": 1.5,
                    },
                },
            )
        return self._client

    def _get_search_client(self) -> genai.Client:
        if self._search_client is None:
            self._search_client = genai.Client(
                api_key=self.config.gemini_api_key,
                http_options={
                    "timeout": 8000,
                    "retry_options": {"attempts": 1},
                },
            )
        return self._search_client

    def _fetch_external_research(self, client_request: str, project_type: str) -> list[ExternalReference]:
        """Run optional Google Search grounding only when external standards/APIs merit verification."""
        global _search_cooldown_until
        if not self.config.enable_web_research or not self.config.ai_configured:
            return []
        if not _RESEARCH_TRIGGER_RE.search(client_request):
            return []
        if time.monotonic() < _search_cooldown_until:
            return []

        try:
            client = self._get_search_client()
            interaction = client.interactions.create(
                model=self.config.gemini_model,
                input=(
                    f"Identify up to 3 authoritative external technical, compliance, or integration "
                    f"references relevant to this {project_type} request (do not assume unstated features): "
                    f"{client_request[:500]}"
                ),
                tools=[{"type": "google_search"}],
                generation_config={"max_output_tokens": 768},
                store=False,
            )
            return _extract_external_references(interaction)[:4]
        except Exception as exc:
            err_str = str(exc).lower()
            if "429" in err_str or "quota" in err_str or "too_many_requests" in err_str:
                _search_cooldown_until = time.monotonic() + 300.0
                logger.info("Google Search grounding unavailable on current quota tier; skipping for 5m.")
            else:
                logger.info("Optional Google Search grounding skipped (%s).", type(exc).__name__)
            return []

    def _repair_invalid_json(
        self,
        *,
        client_request: str,
        raw_text: str,
        schema_dict: dict[str, Any],
    ) -> SlimGeminiExtractionOutput:
        """Single fast schema-repair call if streamed JSON fails Pydantic validation."""
        client = self._get_client()
        repair_prompt = (
            "Return ONLY valid JSON matching the required schema. "
            "Preserve exact verbatim evidence quotes from the client request.\n\n"
            f"ORIGINAL CLIENT REQUEST:\n{client_request}\n\n"
            f"PREVIOUS OUTPUT:\n{raw_text[:3000]}"
        )
        try:
            interaction = client.interactions.create(
                model=self.config.gemini_model,
                input=repair_prompt,
                system_instruction=_SYSTEM_INSTRUCTION,
                generation_config=_generation_config_for_model(
                    self.config.gemini_model, self.config.thinking_level, max_tokens=6144
                ),
                response_format={
                    "type": "text",
                    "mime_type": "application/json",
                    "schema": schema_dict,
                },
                store=False,
            )
            repaired_text = getattr(interaction, "output_text", None) or ""
            return SlimGeminiExtractionOutput.model_validate_json(_strip_json_fences(repaired_text))
        except Exception as exc:
            if isinstance(exc, GeminiServiceError):
                raise
            raise GeminiServiceError(
                "INVALID_MODEL_JSON",
                "The AI response could not be parsed cleanly. Please retry or run a basic offline review.",
                status_code=502,
                retryable=True,
            ) from exc

    def analyze_request_stream(
        self, client_request: str, *, use_web_research: bool = True
    ) -> Iterator[dict[str, Any]]:
        """Stream live stage progress, progressive validated sections, and final AnalysisResult."""
        schema_dict = _inline_json_schema(SlimGeminiExtractionOutput.model_json_schema())
        client = self._get_client()

        yield {"event": "stage", "data": {"stage": "connecting", "message": "Reading client request…"}}

        prompt = (
            "Analyze the client project request below and return valid JSON.\n\n"
            f"CLIENT REQUEST:\n{client_request}"
        )

        chunks: list[str] = []
        scanner = _TopLevelJsonFieldScanner()
        partial_state: dict[str, Any] = {}

        stage_messages = {
            "project_type": "Detecting project scope…",
            "confirmed_requirements": "Verifying evidence-backed requirements…",
            "unclear_statements": "Identifying ambiguous wording…",
            "missing_information": "Detecting missing project details…",
            "pending_decisions": "Listing pending client decisions…",
            "brief_draft": "Drafting structured project brief…",
            "deliverables": "Generating deliverables checklist…",
            "client_questions": "Prioritizing client clarification questions…",
            "project_risks": "Evaluating delivery risks…",
        }

        try:
            stream = client.interactions.create(
                model=self.config.gemini_model,
                input=prompt,
                system_instruction=_SYSTEM_INSTRUCTION,
                generation_config=_generation_config_for_model(
                    self.config.gemini_model, self.config.thinking_level, max_tokens=6144
                ),
                response_format={
                    "type": "text",
                    "mime_type": "application/json",
                    "schema": schema_dict,
                },
                store=False,
                stream=True,
            )

            for ev in stream:
                ev_type = getattr(ev, "event_type", None)
                if ev_type == "step.delta":
                    delta = getattr(ev, "delta", None)
                    if getattr(delta, "type", None) == "text" and getattr(delta, "text", None):
                        piece = delta.text
                        chunks.append(piece)
                        for key, val in scanner.feed(piece):
                            if key in stage_messages:
                                yield {
                                    "event": "stage",
                                    "data": {"stage": key, "message": stage_messages[key]},
                                }
                            partial_payload = self._build_partial_update(key, val, client_request, partial_state)
                            if partial_payload:
                                yield {"event": "partial", "data": partial_payload}
        except Exception as exc:
            raise _classify_api_error(exc) from exc

        raw_text = "".join(chunks).strip()
        if not raw_text:
            raise GeminiServiceError(
                "EMPTY_MODEL_RESPONSE",
                "The AI service returned an empty response. Please retry.",
                status_code=502,
                retryable=True,
            )

        try:
            parsed = SlimGeminiExtractionOutput.model_validate_json(_strip_json_fences(raw_text))
        except Exception:
            logger.warning("Streamed Gemini JSON failed Pydantic validation; running single repair call.")
            yield {"event": "stage", "data": {"stage": "validating", "message": "Validating structured analysis…"}}
            parsed = self._repair_invalid_json(
                client_request=client_request,
                raw_text=raw_text,
                schema_dict=schema_dict,
            )

        ext_refs: list[ExternalReference] = []
        if use_web_research and self.config.enable_web_research and _RESEARCH_TRIGGER_RE.search(client_request):
            yield {"event": "stage", "data": {"stage": "research", "message": "Checking external technical references…"}}
            ext_refs = self._fetch_external_research(client_request, parsed.project_type)

        result = validate_and_build_result(
            parsed,
            client_request,
            engine="gemini",
            model=self.config.gemini_model,
            web_research_used=bool(ext_refs),
            web_research_available=self.config.enable_web_research,
            external_references=ext_refs,
        )
        yield {"event": "result", "data": result.model_dump()}

    def _build_partial_update(
        self,
        key: str,
        val: Any,
        original_request: str,
        partial_state: dict[str, Any],
    ) -> dict[str, Any] | None:
        """Convert a completed streamed top-level JSON field into a safe progressive UI update."""
        try:
            if key == "project_type" and isinstance(val, str):
                partial_state["project_type"] = val.strip()
                return {"project_type": partial_state["project_type"]}

            if key == "confirmed_requirements" and isinstance(val, list):
                slim_items = [SlimConfirmedRequirement.model_validate(x) for x in val]
                cand = [
                    ConfirmedRequirement(
                        id=f"req-{i}",
                        requirement=item.requirement,
                        evidence_quote=item.evidence_quote,
                        explanation=item.explanation,
                        source_label="Client Provided",
                    )
                    for i, item in enumerate(slim_items, start=1)
                ]
                verified = validate_partial_confirmed(cand, original_request)
                partial_state["confirmed_requirements"] = verified
                return {"confirmed_requirements": [c.model_dump() for c in verified]}

            if key == "unclear_statements" and isinstance(val, list):
                slim_items = [SlimUnclearStatement.model_validate(x) for x in val]
                items = [
                    UnclearStatement(
                        id=f"unc-{i}",
                        phrase=x.phrase,
                        why_ambiguous=x.why_ambiguous,
                        clarification_required=x.clarification_required,
                        source_label="Client Provided",
                    )
                    for i, x in enumerate(slim_items, start=1)
                ]
                return {"unclear_statements": [u.model_dump() for u in items]}

            if key == "missing_information" and isinstance(val, list):
                slim_items = [SlimMissingInformation.model_validate(x) for x in val]
                items = [
                    MissingInformation(
                        id=f"mis-{i}",
                        topic=x.topic,
                        why_needed=x.why_needed,
                        impact=x.impact,
                        source_label="AI Suggested",
                    )
                    for i, x in enumerate(slim_items, start=1)
                ]
                return {"missing_information": [m.model_dump() for m in items]}

            if key == "pending_decisions" and isinstance(val, list):
                slim_items = [SlimPendingDecision.model_validate(x) for x in val]
                items = [
                    PendingDecision(
                        id=f"dec-{i}",
                        decision=x.decision,
                        options_or_context=x.options_or_context,
                        owner=x.owner,
                        source_label="Awaiting Confirmation",
                    )
                    for i, x in enumerate(slim_items, start=1)
                ]
                return {"pending_decisions": [d.model_dump() for d in items]}

            if key == "brief_draft" and isinstance(val, dict):
                draft = SlimBriefDraft.model_validate(val)
                return {"brief_draft": draft.model_dump()}

            if key == "deliverables" and isinstance(val, list):
                slim_items = [SlimDeliverableItem.model_validate(x) for x in val]
                return {
                    "deliverables": [
                        {
                            "id": f"del-{i}",
                            "title": x.title,
                            "description": x.description,
                            "completed": False,
                            "source_label": "AI Suggested",
                        }
                        for i, x in enumerate(slim_items, start=1)
                    ]
                }

            if key == "client_questions" and isinstance(val, list):
                slim_items = [SlimClientQuestion.model_validate(x) for x in val]
                return {
                    "client_questions": [
                        {
                            "id": f"q-{i}",
                            "question": x.question,
                            "priority": x.priority,
                            "addresses": x.addresses,
                            "source_label": "Awaiting Confirmation",
                        }
                        for i, x in enumerate(slim_items, start=1)
                    ]
                }

            if key == "project_risks" and isinstance(val, list):
                slim_items = [SlimProjectRisk.model_validate(x) for x in val]
                return {
                    "project_risks": [
                        {
                            "id": f"risk-{i}",
                            "risk": x.risk,
                            "reason": x.reason,
                            "mitigation": x.mitigation,
                            "severity": x.severity,
                            "source_label": "AI Suggested",
                        }
                        for i, x in enumerate(slim_items, start=1)
                    ]
                }
        except Exception:
            return None
        return None

    def analyze_request(self, client_request: str, *, use_web_research: bool = True) -> AnalysisResult:
        """Synchronous convenience wrapper consuming the fast streaming pipeline."""
        final_result: AnalysisResult | None = None
        for event in self.analyze_request_stream(client_request, use_web_research=use_web_research):
            if event["event"] == "result":
                final_result = AnalysisResult.model_validate(event["data"])
        if final_result is None:
            raise GeminiServiceError(
                "EMPTY_MODEL_RESPONSE",
                "The AI analysis completed without producing a final result.",
                status_code=502,
                retryable=True,
            )
        return final_result

    def regenerate_brief_section(self, req: RegenerateSectionRequest) -> RegeneratedSectionOutput:
        """Regenerate one brief section using current context while preserving user edits elsewhere."""
        if req.section_key not in BRIEF_SECTION_KEYS:
            raise GeminiServiceError(
                "INVALID_SECTION",
                f"Unsupported brief section '{req.section_key}'.",
                status_code=400,
                retryable=False,
            )

        client = self._get_client()
        schema_dict = _inline_json_schema(RegeneratedSectionOutput.model_json_schema())
        context_json = json.dumps(
            {
                "section_to_regenerate": req.section_key,
                "current_brief": req.current_brief,
                "confirmed_requirements": req.confirmed_requirements,
                "unclear_statements": req.unclear_statements,
                "missing_information": req.missing_information,
                "pending_decisions": req.pending_decisions,
            },
            ensure_ascii=False,
        )
        prompt = (
            f"Regenerate ONLY '{req.section_key}' for the project brief.\n"
            f"Original client request:\n{req.original_request}\n\n"
            f"Context JSON:\n{context_json}"
        )

        try:
            interaction = client.interactions.create(
                model=self.config.gemini_model,
                input=prompt,
                system_instruction=_REGENERATE_INSTRUCTION,
                generation_config=_generation_config_for_model(
                    self.config.gemini_model, self.config.thinking_level, max_tokens=2048
                ),
                response_format={
                    "type": "text",
                    "mime_type": "application/json",
                    "schema": schema_dict,
                },
                store=False,
            )
        except Exception as exc:
            raise _classify_api_error(exc) from exc

        raw_text = getattr(interaction, "output_text", None) or ""
        try:
            return RegeneratedSectionOutput.model_validate_json(_strip_json_fences(raw_text))
        except Exception as exc:
            raise GeminiServiceError(
                "INVALID_MODEL_JSON",
                "Section regeneration returned malformed data. Please retry.",
                status_code=502,
                retryable=True,
            ) from exc

    def generate_workflows(self, req: WorkflowGenerationRequest) -> WorkflowGenerationResponse:
        """Synthesize structured workflow graphs directly from existing analysis JSON."""
        categories = detect_supported_categories(req)
        supported_ids: set[WorkflowCategoryId] = {c.category for c in categories if c.supported}

        client = self._get_client()
        schema_dict = _inline_json_schema(SlimWorkflowsOutput.model_json_schema())
        compact_context = {
            "project_type": req.project_type,
            "original_request": req.original_request,
            "supported_categories": [
                {"category": c.category, "label": c.label}
                for c in categories
                if c.supported
            ],
            "confirmed_requirements": req.confirmed_requirements[:8],
            "unclear_statements": req.unclear_statements[:6],
            "missing_information": req.missing_information[:6],
            "pending_decisions": req.pending_decisions[:6],
            "deliverables": req.deliverables[:6],
            "technical_requirements": req.project_brief.get("technical_requirements", "Not specified"),
        }
        prompt = (
            "Build grounded workflow JSON for ONLY the listed `supported_categories` using the "
            "existing analysis data below.\n\n"
            f"CONTEXT JSON:\n{json.dumps(compact_context, ensure_ascii=False)}"
        )

        try:
            interaction = client.interactions.create(
                model=self.config.gemini_model,
                input=prompt,
                system_instruction=_WORKFLOW_INSTRUCTION,
                generation_config=_generation_config_for_model(
                    self.config.gemini_model, self.config.thinking_level, max_tokens=4096
                ),
                response_format={
                    "type": "text",
                    "mime_type": "application/json",
                    "schema": schema_dict,
                },
                store=False,
            )
        except Exception as exc:
            raise _classify_api_error(exc) from exc

        raw_text = getattr(interaction, "output_text", None) or ""
        try:
            slim = SlimWorkflowsOutput.model_validate_json(_strip_json_fences(raw_text))
        except Exception as exc:
            raise GeminiServiceError(
                "INVALID_MODEL_JSON",
                "Workflow generation returned malformed JSON. Please retry or generate an offline workflow.",
                status_code=502,
                retryable=True,
            ) from exc

        try:
            workflows, notes = hydrate_and_validate_workflows(slim, req, supported_ids)
        except WorkflowValidationError as exc:
            raise GeminiServiceError(
                "WORKFLOW_VALIDATION_FAILED",
                str(exc),
                status_code=422,
                retryable=True,
            ) from exc
        return WorkflowGenerationResponse(
            workflows=workflows,
            categories=categories,
            engine="gemini",
            model=self.config.gemini_model,
            generated_at=datetime.now(timezone.utc).isoformat(),
            validation_notes=notes,
        )

    def evaluate_client_reply(
        self, req: ApplyReplyRequest
    ) -> list[tuple[str, Any, str, str]]:
        """Single Gemini call classifying open items against a client's reply text."""
        open_items: list[dict[str, str]] = []
        for u in req.unclear_statements:
            uid = str(u.get("id", "")).strip()
            if uid:
                open_items.append(
                    {
                        "item_id": uid,
                        "current_status": "unclear",
                        "label": f"{u.get('phrase', '')}: {u.get('clarification_required', '')}",
                    }
                )
        for m in req.missing_information:
            mid = str(m.get("id", "")).strip()
            if mid:
                open_items.append(
                    {
                        "item_id": mid,
                        "current_status": "missing",
                        "label": f"{m.get('topic', '')}: {m.get('why_needed', '')}",
                    }
                )
        for d in req.pending_decisions:
            did = str(d.get("id", "")).strip()
            if did:
                open_items.append(
                    {
                        "item_id": did,
                        "current_status": "assumed",
                        "label": f"{d.get('decision', '')}: {d.get('options_or_context', '')}",
                    }
                )

        if not open_items:
            return []

        client = self._get_client()
        schema_dict = _inline_json_schema(SlimReplyEvaluationOutput.model_json_schema())
        prompt = (
            "Match each open item against the CLIENT REPLY below.\n\n"
            f"OPEN ITEMS JSON:\n{json.dumps(open_items, ensure_ascii=False)}\n\n"
            f"CLIENT REPLY:\n{req.client_reply}"
        )

        try:
            interaction = client.interactions.create(
                model=self.config.gemini_model,
                input=prompt,
                system_instruction=_REPLY_INSTRUCTION,
                generation_config=_generation_config_for_model(
                    self.config.gemini_model, self.config.thinking_level, max_tokens=2048
                ),
                response_format={
                    "type": "text",
                    "mime_type": "application/json",
                    "schema": schema_dict,
                },
                store=False,
            )
        except Exception as exc:
            raise _classify_api_error(exc) from exc

        raw_text = getattr(interaction, "output_text", None) or ""
        try:
            parsed = SlimReplyEvaluationOutput.model_validate_json(_strip_json_fences(raw_text))
        except Exception as exc:
            raise GeminiServiceError(
                "INVALID_MODEL_JSON",
                "Reply analysis returned malformed JSON. Please retry or use fallback reply check.",
                status_code=502,
                retryable=True,
            ) from exc

        return [
            (p.item_id, p.proposed_status, p.reply_quote, p.reason)
            for p in parsed.proposals
        ]
