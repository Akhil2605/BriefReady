"""Flask REST API & production SPA server for BriefReady."""

from __future__ import annotations

import logging
from pathlib import Path
from typing import Any

from flask import Flask, jsonify, request, send_from_directory
from flask_cors import CORS
from pydantic import ValidationError

from backend.config import MAX_REQUEST_CHARS, MIN_REQUEST_CHARS, AppConfig, load_config
from backend.fallback_engine import run_fallback_analysis
from backend.gemini_service import GeminiAnalyzerService, GeminiServiceError
from backend.schemas import (
    BRIEF_SECTION_KEYS,
    AnalyzeRequest,
    RegeneratedSectionOutput,
    RegenerateSectionRequest,
)
from backend.validator import _sanitize_brief
from backend.schemas import ConfirmedRequirement, DeliverableItem, PendingDecision, ProjectBrief

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
logger = logging.getLogger("briefready.api")

_FRONTEND_DIST = Path(__file__).resolve().parent.parent / "frontend" / "dist"


def _fallback_regenerate_section(req: RegenerateSectionRequest) -> RegeneratedSectionOutput:
    """Deterministic fallback regeneration for a single Project Brief section."""
    fallback = run_fallback_analysis(req.original_request, fallback_reason="Section regenerated via fallback")
    brief_dict = fallback.project_brief.model_dump()
    content = str(brief_dict.get(req.section_key, "Not specified"))
    unresolved = req.section_key in fallback.project_brief.unresolved_fields
    return RegeneratedSectionOutput(content=content, is_unresolved=unresolved)


def create_app(
    config: AppConfig | None = None,
    analyzer_service: Any | None = None,
) -> Flask:
    cfg = config or load_config()
    static_folder = str(_FRONTEND_DIST) if _FRONTEND_DIST.exists() else None
    app = Flask(__name__, static_folder=static_folder, static_url_path="/")

    if not cfg.is_production:
        CORS(app, resources={r"/api/*": {"origins": "*"}})

    service = analyzer_service or GeminiAnalyzerService(cfg)

    @app.get("/api/health")
    def health() -> tuple[Any, int]:
        return (
            jsonify(
                {
                    "status": "ok",
                    "service": "BriefReady API",
                    "ai_configured": cfg.ai_configured,
                    "model": cfg.gemini_model,
                    "thinking_level": cfg.thinking_level,
                    "web_research_available": cfg.enable_web_research and cfg.ai_configured,
                    "environment": cfg.flask_env,
                    "storage_mode": "stateless_in_memory",
                }
            ),
            200,
        )

    @app.post("/api/analyze")
    def analyze() -> tuple[Any, int]:
        payload = request.get_json(silent=True)
        if not isinstance(payload, dict):
            return jsonify({"error": "INVALID_JSON", "message": "Request body must be valid JSON."}), 400

        try:
            parsed_req = AnalyzeRequest.model_validate(payload)
        except ValidationError:
            return jsonify({"error": "VALIDATION_ERROR", "message": "Missing or invalid 'client_request' field."}), 400

        text = parsed_req.client_request.strip()
        if not text:
            return jsonify({"error": "EMPTY_INPUT", "message": "Please paste a client project request before analyzing."}), 400
        if len(text) < MIN_REQUEST_CHARS:
            return jsonify({"error": "INPUT_TOO_SHORT", "message": f"Client request must be at least {MIN_REQUEST_CHARS} characters."}), 400
        if len(text) > MAX_REQUEST_CHARS:
            return jsonify({"error": "INPUT_TOO_LONG", "message": f"Client request exceeds the {MAX_REQUEST_CHARS:,}-character limit."}), 400

        # Do NOT log client request text for privacy (Section 15).
        logger.info("Analyzing request (%d chars, web_research=%s)", len(text), parsed_req.use_web_research)

        if not cfg.ai_configured:
            result = run_fallback_analysis(
                text,
                fallback_reason="Gemini API key is not configured on the backend; ran deterministic fallback analyzer.",
                web_research_available=False,
            )
            return jsonify(result.model_dump()), 200

        try:
            result = service.analyze_request(text, use_web_research=parsed_req.use_web_research)
            return jsonify(result.model_dump()), 200
        except GeminiServiceError as exc:
            logger.warning("Gemini analysis error (%s): switching to transparent fallback", exc.code)
            result = run_fallback_analysis(
                text,
                fallback_reason=f"{exc.message} (Code: {exc.code})",
                web_research_available=False,
            )
            return jsonify(result.model_dump()), 200
        except Exception as exc:
            logger.exception("Unexpected error during analysis: %s", type(exc).__name__)
            result = run_fallback_analysis(
                text,
                fallback_reason="Unexpected AI service error; ran deterministic fallback analyzer.",
                web_research_available=False,
            )
            return jsonify(result.model_dump()), 200

    @app.post("/api/regenerate-section")
    def regenerate_section() -> tuple[Any, int]:
        payload = request.get_json(silent=True)
        if not isinstance(payload, dict):
            return jsonify({"error": "INVALID_JSON", "message": "Request body must be valid JSON."}), 400

        try:
            parsed_req = RegenerateSectionRequest.model_validate(payload)
        except ValidationError:
            return jsonify({"error": "VALIDATION_ERROR", "message": "Invalid section regeneration payload."}), 400

        if parsed_req.section_key not in BRIEF_SECTION_KEYS:
            return jsonify({"error": "INVALID_SECTION", "message": f"Unknown brief section '{parsed_req.section_key}'."}), 400

        original = parsed_req.original_request.strip()
        if not original or len(original) > MAX_REQUEST_CHARS:
            return jsonify({"error": "INVALID_INPUT", "message": "Valid original_request is required."}), 400

        engine = "gemini"
        fallback_reason = ""
        if not cfg.ai_configured:
            engine = "fallback"
            fallback_reason = "Gemini API key not configured; used deterministic fallback."
            regen = _fallback_regenerate_section(parsed_req)
        else:
            try:
                regen = service.regenerate_brief_section(parsed_req)
            except GeminiServiceError as exc:
                logger.warning("Gemini section regeneration error (%s); using fallback", exc.code)
                engine = "fallback"
                fallback_reason = f"{exc.message} (Code: {exc.code})"
                regen = _fallback_regenerate_section(parsed_req)

        # Pass through Python brief guard so regenerated timeline/tech never fabricates facts.
        candidate_brief = dict(parsed_req.current_brief)
        candidate_brief[parsed_req.section_key] = regen.content
        for k in BRIEF_SECTION_KEYS:
            candidate_brief.setdefault(k, "Not specified")
        candidate_brief.setdefault("unresolved_fields", [])

        try:
            brief_obj = ProjectBrief.model_validate(candidate_brief)
            confirmed_objs = [
                ConfirmedRequirement.model_validate(item)
                for item in parsed_req.confirmed_requirements
            ]
            decision_objs = [
                PendingDecision.model_validate(item)
                for item in parsed_req.pending_decisions
            ]
            sanitized_brief, _ = _sanitize_brief(
                brief_obj,
                original,
                confirmed_objs,
                decision_objs,
                [DeliverableItem(id="d", title="Scope sign-off", description="")],
            )
            final_content = getattr(sanitized_brief, parsed_req.section_key)
            final_unresolved = parsed_req.section_key in sanitized_brief.unresolved_fields
        except Exception:
            final_content = regen.content
            final_unresolved = regen.is_unresolved

        return (
            jsonify(
                {
                    "section_key": parsed_req.section_key,
                    "content": final_content,
                    "is_unresolved": final_unresolved,
                    "engine": engine,
                    "fallback_reason": fallback_reason,
                }
            ),
            200,
        )

    @app.get("/", defaults={"path": ""})
    @app.get("/<path:path>")
    def serve_spa(path: str) -> Any:
        if path.startswith("api/"):
            return jsonify({"error": "NOT_FOUND", "message": "API endpoint not found."}), 404
        if _FRONTEND_DIST.exists():
            candidate = _FRONTEND_DIST / path
            if path and candidate.exists() and candidate.is_file():
                return send_from_directory(_FRONTEND_DIST, path)
            index_file = _FRONTEND_DIST / "index.html"
            if index_file.exists():
                return send_from_directory(_FRONTEND_DIST, "index.html")
        return jsonify({"service": "BriefReady API", "status": "ok", "frontend": "not_built"}), 200

    return app


app = create_app()

if __name__ == "__main__":
    cfg = load_config()
    app.run(host="0.0.0.0", port=cfg.port, debug=not cfg.is_production)
