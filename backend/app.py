"""Flask REST & SSE API and production SPA server for BriefReady."""

from __future__ import annotations

import json
import logging
from pathlib import Path
from typing import Any, Iterator

from flask import Flask, Response, jsonify, request, send_from_directory, stream_with_context
from flask_cors import CORS
from pydantic import ValidationError

from backend.config import MAX_REQUEST_CHARS, MIN_REQUEST_CHARS, AppConfig, load_config
from backend.fallback_engine import run_fallback_analysis, run_fallback_reply_evaluation
from backend.gemini_service import GeminiAnalyzerService, GeminiServiceError
from backend.schemas import (
    BRIEF_SECTION_KEYS,
    AnalyzeRequest,
    ApplyReplyRequest,
    ApplyReplyResponse,
    ClientQuestion,
    ConfirmedRequirement,
    DeliverableItem,
    MissingInformation,
    PendingDecision,
    ProjectBrief,
    RegeneratedSectionOutput,
    RegenerateSectionRequest,
    UnclearStatement,
    WorkflowGenerationRequest,
    WorkflowGenerationResponse,
)
from backend.validator import _sanitize_brief, verify_reply_proposals
from backend.workflow_engine import (
    WorkflowValidationError,
    build_fallback_workflows,
    detect_supported_categories,
)

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
logger = logging.getLogger("briefready.api")

_FRONTEND_DIST = Path(__file__).resolve().parent.parent / "frontend" / "dist"


def _fallback_regenerate_section(req: RegenerateSectionRequest) -> RegeneratedSectionOutput:
    """Deterministic fallback regeneration for a single Project Brief section."""
    fallback = run_fallback_analysis(req.original_request, fallback_reason="Section updated via offline review.")
    brief_dict = fallback.project_brief.model_dump()
    content = str(brief_dict.get(req.section_key, "Not specified"))
    unresolved = req.section_key in fallback.project_brief.unresolved_fields
    return RegeneratedSectionOutput(content=content, is_unresolved=unresolved)


def _format_sse(event: str, data: Any) -> str:
    return f"event: {event}\ndata: {json.dumps(data, ensure_ascii=False)}\n\n"


def _validate_analyze_payload(payload: Any) -> tuple[AnalyzeRequest | None, tuple[Any, int] | None]:
    if not isinstance(payload, dict):
        return None, (jsonify({"error": "INVALID_JSON", "message": "Request body must be valid JSON."}), 400)
    try:
        parsed_req = AnalyzeRequest.model_validate(payload)
    except ValidationError:
        return None, (jsonify({"error": "VALIDATION_ERROR", "message": "Missing or invalid 'client_request' field."}), 400)

    text = parsed_req.client_request.strip()
    if not text:
        return None, (jsonify({"error": "EMPTY_INPUT", "message": "Please paste a client project request before analyzing."}), 400)
    if len(text) < MIN_REQUEST_CHARS:
        return None, (jsonify({"error": "INPUT_TOO_SHORT", "message": f"Client request must be at least {MIN_REQUEST_CHARS} characters."}), 400)
    if len(text) > MAX_REQUEST_CHARS:
        return None, (jsonify({"error": "INPUT_TOO_LONG", "message": f"Client request exceeds the {MAX_REQUEST_CHARS:,}-character limit."}), 400)
    return parsed_req, None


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
        parsed_req, err_resp = _validate_analyze_payload(payload)
        if err_resp or parsed_req is None:
            return err_resp  # type: ignore[return-value]

        text = parsed_req.client_request.strip()
        # Never log raw client request text.
        logger.info("Analyze request (%d chars, use_fallback=%s)", len(text), parsed_req.use_fallback)

        if parsed_req.use_fallback or not cfg.ai_configured:
            reason = (
                "Generated using basic offline analysis because AI service is unconfigured."
                if not cfg.ai_configured
                else "Generated using basic offline analysis at your request."
            )
            result = run_fallback_analysis(
                text,
                fallback_reason=reason,
                web_research_available=False,
            )
            return jsonify(result.model_dump()), 200

        try:
            result = service.analyze_request(text, use_web_research=parsed_req.use_web_research)
            return jsonify(result.model_dump()), 200
        except GeminiServiceError as exc:
            logger.warning("Gemini analysis failed (%s); returning explicit error status %d", exc.code, exc.status_code)
            return (
                jsonify(
                    {
                        "error": exc.code,
                        "message": exc.message,
                        "fallback_available": True,
                        "retryable": exc.retryable,
                    }
                ),
                exc.status_code,
            )
        except Exception as exc:
            logger.exception("Unexpected error during analysis: %s", type(exc).__name__)
            return (
                jsonify(
                    {
                        "error": "ANALYSIS_FAILED",
                        "message": "An unexpected server error occurred during analysis. Please retry or use basic offline review.",
                        "fallback_available": True,
                        "retryable": True,
                    }
                ),
                500,
            )

    @app.post("/api/analyze/stream")
    def analyze_stream() -> Any:
        payload = request.get_json(silent=True)
        parsed_req, err_resp = _validate_analyze_payload(payload)
        if err_resp or parsed_req is None:
            return err_resp

        text = parsed_req.client_request.strip()
        logger.info("Streaming analyze request (%d chars, use_fallback=%s)", len(text), parsed_req.use_fallback)

        def generate() -> Iterator[str]:
            if parsed_req.use_fallback or not cfg.ai_configured:
                yield _format_sse("stage", {"stage": "fallback", "message": "Running basic offline review…"})
                reason = (
                    "Generated using basic offline analysis because AI service is unconfigured."
                    if not cfg.ai_configured
                    else "Generated using basic offline analysis at your request."
                )
                result = run_fallback_analysis(text, fallback_reason=reason, web_research_available=False)
                yield _format_sse("result", result.model_dump())
                return

            try:
                if hasattr(service, "analyze_request_stream"):
                    for event in service.analyze_request_stream(
                        text, use_web_research=parsed_req.use_web_research
                    ):
                        yield _format_sse(event["event"], event["data"])
                else:
                    yield _format_sse("stage", {"stage": "analyzing", "message": "Analyzing client request…"})
                    result = service.analyze_request(text, use_web_research=parsed_req.use_web_research)
                    yield _format_sse("result", result.model_dump())
            except GeminiServiceError as exc:
                logger.warning("Streaming Gemini error (%s)", exc.code)
                yield _format_sse(
                    "error",
                    {
                        "error": exc.code,
                        "message": exc.message,
                        "fallback_available": True,
                        "retryable": exc.retryable,
                    },
                )
            except Exception as exc:
                logger.exception("Unexpected error during streaming analysis: %s", type(exc).__name__)
                yield _format_sse(
                    "error",
                    {
                        "error": "ANALYSIS_FAILED",
                        "message": "An unexpected error occurred during analysis. Please retry or use basic offline review.",
                        "fallback_available": True,
                        "retryable": True,
                    },
                )

        return Response(
            stream_with_context(generate()),
            mimetype="text/event-stream",
            headers={
                "Cache-Control": "no-cache",
                "X-Accel-Buffering": "no",
            },
        )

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
            fallback_reason = "AI service unconfigured; section updated via basic offline review."
            regen = _fallback_regenerate_section(parsed_req)
        else:
            try:
                regen = service.regenerate_brief_section(parsed_req)
            except GeminiServiceError as exc:
                logger.warning("Section regeneration error (%s)", exc.code)
                return (
                    jsonify(
                        {
                            "error": exc.code,
                            "message": exc.message,
                            "retryable": exc.retryable,
                        }
                    ),
                    exc.status_code,
                )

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

    @app.post("/api/workflows/generate")
    def generate_workflows_endpoint() -> tuple[Any, int]:
        payload = request.get_json(silent=True)
        if not isinstance(payload, dict):
            return jsonify({"error": "INVALID_JSON", "message": "Request body must be valid JSON."}), 400
        try:
            parsed_req = WorkflowGenerationRequest.model_validate(payload)
        except ValidationError:
            return jsonify({"error": "VALIDATION_ERROR", "message": "Invalid workflow generation payload."}), 400

        original = parsed_req.original_request.strip()
        if not original or len(original) > MAX_REQUEST_CHARS:
            return jsonify({"error": "INVALID_INPUT", "message": "Valid original_request is required."}), 400

        categories = detect_supported_categories(parsed_req)
        supported_ids = [c.category for c in categories if c.supported]

        if parsed_req.use_fallback or not cfg.ai_configured:
            from datetime import datetime, timezone

            workflows = build_fallback_workflows(parsed_req, supported_ids)
            resp = WorkflowGenerationResponse(
                workflows=workflows,
                categories=categories,
                engine="fallback",
                model="offline-fallback",
                generated_at=datetime.now(timezone.utc).isoformat(),
                validation_notes=[],
            )
            return jsonify(resp.model_dump()), 200

        try:
            resp = service.generate_workflows(parsed_req)
            return jsonify(resp.model_dump()), 200
        except WorkflowValidationError as exc:
            logger.warning("Generated workflow failed validation: %s", exc)
            return (
                jsonify(
                    {
                        "error": "WORKFLOW_VALIDATION_FAILED",
                        "message": str(exc),
                        "fallback_available": True,
                        "retryable": True,
                    }
                ),
                422,
            )
        except GeminiServiceError as exc:
            logger.warning("Gemini workflow generation failed (%s)", exc.code)
            return (
                jsonify(
                    {
                        "error": exc.code,
                        "message": exc.message,
                        "fallback_available": True,
                        "retryable": exc.retryable,
                    }
                ),
                exc.status_code,
            )
        except Exception as exc:
            logger.exception("Unexpected error during workflow generation: %s", type(exc).__name__)
            return (
                jsonify(
                    {
                        "error": "WORKFLOW_FAILED",
                        "message": "Unable to generate workflow right now. Retry or generate an offline workflow.",
                        "fallback_available": True,
                        "retryable": True,
                    }
                ),
                500,
            )

    @app.post("/api/apply-reply")
    def apply_reply_endpoint() -> tuple[Any, int]:
        payload = request.get_json(silent=True)
        if not isinstance(payload, dict):
            return jsonify({"error": "INVALID_JSON", "message": "Request body must be valid JSON."}), 400
        try:
            parsed_req = ApplyReplyRequest.model_validate(payload)
        except ValidationError:
            return jsonify({"error": "VALIDATION_ERROR", "message": "Invalid reply payload."}), 400

        reply_text = parsed_req.client_reply.strip()
        if not reply_text:
            return jsonify({"error": "EMPTY_REPLY", "message": "Paste a client reply before applying."}), 400
        if len(reply_text) > MAX_REQUEST_CHARS:
            return jsonify({"error": "INPUT_TOO_LONG", "message": f"Client reply exceeds {MAX_REQUEST_CHARS:,} characters."}), 400

        # Never log or persist client_reply text.
        logger.info("Apply reply request (%d chars, use_fallback=%s)", len(reply_text), parsed_req.use_fallback)

        confirmed_objs = [ConfirmedRequirement.model_validate(x) for x in parsed_req.confirmed_requirements]
        unclear_objs = [UnclearStatement.model_validate(x) for x in parsed_req.unclear_statements]
        missing_objs = [MissingInformation.model_validate(x) for x in parsed_req.missing_information]
        pending_objs = [PendingDecision.model_validate(x) for x in parsed_req.pending_decisions]
        question_objs = [ClientQuestion.model_validate(x) for x in parsed_req.client_questions]

        engine = "gemini"
        model_name = cfg.gemini_model
        fallback_reason = ""

        if parsed_req.use_fallback or not cfg.ai_configured:
            engine = "fallback"
            model_name = "offline-fallback"
            raw_proposals, fallback_reason = run_fallback_reply_evaluation(parsed_req)
            if not cfg.ai_configured:
                fallback_reason = "Rule-based deterministic fallback used (AI service is not configured)."
        else:
            try:
                raw_proposals = service.evaluate_client_reply(parsed_req)
            except GeminiServiceError as exc:
                logger.warning("Gemini reply evaluation failed (%s)", exc.code)
                return (
                    jsonify(
                        {
                            "error": exc.code,
                            "message": exc.message,
                            "fallback_available": True,
                            "retryable": exc.retryable,
                        }
                    ),
                    exc.status_code,
                )
            except Exception as exc:
                logger.exception("Unexpected error evaluating client reply: %s", type(exc).__name__)
                return (
                    jsonify(
                        {
                            "error": "APPLY_REPLY_FAILED",
                            "message": "Unable to evaluate client reply right now. Retry or run offline fallback analysis.",
                            "fallback_available": True,
                            "retryable": True,
                        }
                    ),
                    500,
                )

        verified, before_score, after_score = verify_reply_proposals(
            raw_proposals,
            reply_text,
            confirmed_objs,
            unclear_objs,
            missing_objs,
            pending_objs,
            question_objs,
        )

        resp = ApplyReplyResponse(
            engine=engine,  # type: ignore[arg-type]
            model=model_name,
            proposals=verified,
            before_readiness=before_score,
            projected_after_readiness=after_score,
            fallback_reason=fallback_reason,
        )
        return jsonify(resp.model_dump()), 200

    @app.get("/", defaults={"path": ""})
    @app.get("/<path:path>")
    def serve_spa(path: str) -> Any:
        if path.startswith("api/"):
            return jsonify({"error": "NOT_FOUND", "message": "API endpoint not found."}), 404
        if _FRONTEND_DIST.exists():
            candidate = _FRONTEND_DIST / path
            if path and candidate.exists() and candidate.is_file():
                return send_from_directory(_FRONTEND_DIST, path)
            if path.startswith("assets/") or Path(path).suffix in {".js", ".mjs", ".css", ".map", ".svg", ".png", ".ico"}:
                return jsonify({"error": "ASSET_NOT_FOUND", "message": "Requested static asset not found."}), 404
            index_file = _FRONTEND_DIST / "index.html"
            if index_file.exists():
                return send_from_directory(_FRONTEND_DIST, "index.html")
        return jsonify({"service": "BriefReady API", "status": "ok", "frontend": "not_built"}), 200

    return app


app = create_app()

if __name__ == "__main__":
    cfg = load_config()
    app.run(host="0.0.0.0", port=cfg.port, debug=not cfg.is_production)
