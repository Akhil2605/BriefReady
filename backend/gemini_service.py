"""Gemini Interactions API integration for BriefReady.

Uses the current Google GenAI Python SDK (`google-genai >= 3.5.0`) and the
Interactions API (`client.interactions.create`) with structured JSON output,
configurable thinking levels, privacy-preserving `store=False`, and optional
Google Search grounding.
"""

from __future__ import annotations

import copy
import json
import logging
from datetime import datetime, timezone
from typing import Any

from google import genai

from backend.config import AppConfig
from backend.schemas import (
    BRIEF_SECTION_KEYS,
    AnalysisResult,
    ExternalReference,
    GeminiExtractionOutput,
    RegeneratedSectionOutput,
    RegenerateSectionRequest,
)
from backend.validator import validate_and_build_result

logger = logging.getLogger("briefready.gemini")

_SYSTEM_INSTRUCTION = """You are BriefReady, a disciplined project requirement analyst.
Your single highest rule is: NEVER turn assumptions into confirmed requirements.

Analyze the user's client request and separate facts from ambiguity:
1. confirmed_requirements: ONLY requirements directly and explicitly stated in the client request.
   - Each item MUST include `evidence_quote`, copied as an EXACT verbatim substring from the original client request.
   - Subjective quality words alone (e.g., "modern", "quickly", "attractive", "easy to use", "professional", "scalable") MUST NOT be placed in confirmed_requirements. Put them in unclear_statements instead.
   - Never invent technologies, frameworks, budgets, target dates, pages, or integrations that the client did not explicitly state.
2. unclear_statements: Subjective, vague, or open-ended words/phrases from the request that need measurable clarification.
3. missing_information: Essential project details absent from the request, tailored to the detected project_type (only include items genuinely relevant to this type of project).
4. pending_decisions: Concrete choices the client or delivery team must approve before implementation begins (clearly distinct from missing information).
5. project_brief: Structured 13-field brief. Write "Not specified" for any absent field (never invent deadlines, budgets, or tech stacks).
6. deliverables: Practical, editable checklist items tailored to this specific project type (not generic boilerplate).
7. client_questions: Direct, plain-language, non-duplicate questions prioritized as Critical, Important, or Optional. Each question must state which gap or unclear phrase it addresses.
8. project_risks: Specific delivery or scope risks caused by the identified gaps or ambiguities.

Keep all explanations concise (1 sentence per field), plain-language, and free of hype or filler. Keep lists focused (typically 2 to 6 highest-value items per section). Do not expose internal reasoning."""

_REGENERATE_INSTRUCTION = """You are BriefReady regenerating ONE specific section of an editable project brief.
Strict rules:
- Use ONLY facts explicitly present in the original client request and verified analysis context.
- NEVER fabricate timelines, budgets, technologies, pages, or acceptance criteria not stated by the client.
- If the information for this section was not provided by the client, write "Not specified" or clearly mark what is awaiting confirmation.
- Return concise, clean, ready-to-edit prose or bullet lines."""


class GeminiServiceError(Exception):
    """Structured error classifying failures for safe API responses and fallback."""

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


def _thinking_config_for_model(model: str, level: str) -> dict[str, Any] | None:
    """Return a supported generation_config dict for the configured model."""
    m = model.lower()
    if "gemini-4-hydrogen" in m or "gemini-4-neon" in m:
        chosen = level if level in {"low", "medium", "high", "xhigh"} else "high"
        return {"thinking_level": chosen}
    if "gemini-4-carbon" in m or "gemini-4-argon" in m or "gemini-3.8" in m:
        chosen = "high" if level == "xhigh" else (level if level in {"low", "medium", "high"} else "medium")
        return {"thinking_level": chosen}
    if "flash-lite" in m or "gemini-3.6" in m:
        chosen = "high" if level == "xhigh" else (level if level in {"minimal", "low", "medium", "high"} else "low")
        return {"thinking_level": chosen}
    return None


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
    """Translate SDK/HTTP exceptions into clean user-safe errors without leaking secrets."""
    msg = str(exc)
    lower = msg.lower()
    code_attr = getattr(exc, "code", None) or getattr(exc, "status_code", None)

    if code_attr in (401, 403) or "api key not valid" in lower or "permission_denied" in lower or "unauthorized" in lower or "unauthenticated" in lower:
        return GeminiServiceError(
            "INVALID_API_KEY",
            "Gemini API authentication failed. Verify GEMINI_API_KEY on the server.",
            status_code=502,
            retryable=False,
        )
    if code_attr == 429 or "resource_exhausted" in lower or "quota" in lower or "rate limit" in lower:
        return GeminiServiceError(
            "QUOTA_EXCEEDED",
            "Gemini API quota or rate limit exceeded. Try again shortly or review in fallback mode.",
            status_code=429,
            retryable=True,
        )
    if "timeout" in lower or "timed out" in lower or "deadline" in lower:
        return GeminiServiceError(
            "API_TIMEOUT",
            "Gemini API request timed out before completion.",
            status_code=504,
            retryable=True,
        )
    if "connection" in lower or "dns" in lower or "network" in lower or "name resolution" in lower or "ssl" in lower:
        return GeminiServiceError(
            "NETWORK_ERROR",
            "Could not reach the Gemini API due to a network connectivity error.",
            status_code=503,
            retryable=True,
        )
    return GeminiServiceError(
        "GEMINI_API_ERROR",
        f"Gemini API error ({type(exc).__name__}).",
        status_code=502,
        retryable=False,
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


class GeminiAnalyzerService:
    """Stateless wrapper around google-genai Interactions API."""

    def __init__(self, config: AppConfig) -> None:
        self.config = config
        self._client: genai.Client | None = None

    def _get_client(self) -> genai.Client:
        if not self.config.ai_configured:
            raise GeminiServiceError(
                "MISSING_API_KEY",
                "GEMINI_API_KEY is not configured on the backend.",
                status_code=503,
                retryable=False,
            )
        if self._client is None:
            # Explicit timeout (60s) and bounded retries prevent silent multi-minute SDK backoff hangs.
            self._client = genai.Client(
                api_key=self.config.gemini_api_key,
                http_options={
                    "timeout": 60000,
                    "retry_options": {
                        "attempts": 2,
                        "initial_delay": 0.5,
                        "max_delay": 2.0,
                    },
                },
            )
        return self._client

    def _create_structured_interaction(
        self,
        *,
        prompt: str,
        system_instruction: str,
        schema_dict: dict[str, Any],
        use_web_search: bool = False,
    ) -> Any:
        client = self._get_client()
        kwargs: dict[str, Any] = {
            "model": self.config.gemini_model,
            "input": prompt,
            "system_instruction": system_instruction,
            "store": False,
            "response_format": {
                "type": "text",
                "mime_type": "application/json",
                "schema": schema_dict,
            },
        }
        gen_cfg = _thinking_config_for_model(self.config.gemini_model, self.config.thinking_level)
        if gen_cfg:
            kwargs["generation_config"] = gen_cfg
        if use_web_search:
            kwargs["tools"] = [{"type": "google_search"}]

        try:
            return client.interactions.create(**kwargs)
        except Exception as exc:
            # Graceful fallback without google_search if search tool is unavailable or rate-limited.
            if use_web_search:
                logger.warning("Google Search grounding unavailable (%s); retrying core Gemini call.", type(exc).__name__)
                kwargs.pop("tools", None)
                try:
                    return client.interactions.create(**kwargs)
                except Exception as retry_exc:
                    raise _classify_api_error(retry_exc) from retry_exc
            raise _classify_api_error(exc) from exc

    def analyze_request(self, client_request: str, *, use_web_research: bool = False) -> AnalysisResult:
        """Run Gemini structured analysis, validate JSON, and enforce Python evidence rules."""
        schema_dict = _inline_json_schema(GeminiExtractionOutput.model_json_schema())
        want_search = bool(use_web_research and self.config.enable_web_research)

        research_note = (
            "Optional external web research is ENABLED for this call. Use Google Search ONLY if current external technical standards, compliance rules, or third-party APIs directly clarify missing dependencies. Keep all external insights clearly separated under missing_information, pending_decisions, or project_risks—NEVER mark web search findings as confirmed_requirements."
            if want_search
            else "External web research is DISABLED. Rely strictly on the client request and your engineering analysis."
        )

        prompt = (
            f"Analyze the following raw client project request.\n"
            f"{research_note}\n\n"
            f"--- BEGIN ORIGINAL CLIENT REQUEST ---\n"
            f"{client_request}\n"
            f"--- END ORIGINAL CLIENT REQUEST ---\n\n"
            f"Return valid JSON strictly matching the requested schema."
        )

        interaction = self._create_structured_interaction(
            prompt=prompt,
            system_instruction=_SYSTEM_INSTRUCTION,
            schema_dict=schema_dict,
            use_web_search=want_search,
        )

        raw_text = getattr(interaction, "output_text", None) or ""
        if not raw_text:
            raise GeminiServiceError(
                "EMPTY_MODEL_RESPONSE",
                "Gemini returned an empty response.",
                status_code=502,
                retryable=True,
            )

        parsed: GeminiExtractionOutput | None = None
        try:
            parsed = GeminiExtractionOutput.model_validate_json(_strip_json_fences(raw_text))
        except Exception:
            # One safe correction attempt without storing user input on server.
            logger.warning("Gemini JSON failed Pydantic validation; requesting safe schema repair.")
            repair_prompt = (
                "Your previous JSON output did not validate against the required schema. "
                "Return ONLY corrected JSON matching every required field and array item schema, "
                "keeping every confirmed requirement strictly verbatim-quoted from the client request below.\n\n"
                f"ORIGINAL CLIENT REQUEST:\n{client_request}\n\n"
                f"PREVIOUS INVALID OUTPUT:\n{raw_text[:4000]}"
            )
            repaired = self._create_structured_interaction(
                prompt=repair_prompt,
                system_instruction=_SYSTEM_INSTRUCTION,
                schema_dict=schema_dict,
                use_web_search=False,
            )
            repaired_text = getattr(repaired, "output_text", None) or ""
            try:
                parsed = GeminiExtractionOutput.model_validate_json(_strip_json_fences(repaired_text))
            except Exception as repair_exc:
                raise GeminiServiceError(
                    "INVALID_MODEL_JSON",
                    "Gemini returned malformed JSON that failed schema validation.",
                    status_code=502,
                    retryable=True,
                ) from repair_exc

        ext_refs = _extract_external_references(interaction) if want_search else []

        return validate_and_build_result(
            parsed,
            client_request,
            engine="gemini",
            model=self.config.gemini_model,
            web_research_used=want_search and bool(ext_refs),
            web_research_available=self.config.enable_web_research,
            external_references=ext_refs,
        )

    def regenerate_brief_section(self, req: RegenerateSectionRequest) -> RegeneratedSectionOutput:
        """Regenerate one brief section using current context while preserving user edits elsewhere."""
        if req.section_key not in BRIEF_SECTION_KEYS:
            raise GeminiServiceError(
                "INVALID_SECTION",
                f"Unsupported brief section '{req.section_key}'.",
                status_code=400,
                retryable=False,
            )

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
            f"Regenerate ONLY the '{req.section_key}' field for the project brief.\n"
            f"Original client request:\n{req.original_request}\n\n"
            f"Current context JSON:\n{context_json}\n"
        )

        interaction = self._create_structured_interaction(
            prompt=prompt,
            system_instruction=_REGENERATE_INSTRUCTION,
            schema_dict=schema_dict,
            use_web_search=False,
        )
        raw_text = getattr(interaction, "output_text", None) or ""
        try:
            return RegeneratedSectionOutput.model_validate_json(_strip_json_fences(raw_text))
        except Exception as exc:
            raise GeminiServiceError(
                "INVALID_MODEL_JSON",
                "Section regeneration returned malformed JSON.",
                status_code=502,
                retryable=True,
            ) from exc
