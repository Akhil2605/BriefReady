"""Flask REST & SSE endpoint tests covering validation, streaming, explicit errors, and fallback."""

from backend.app import create_app
from backend.config import AppConfig
from backend.fallback_engine import run_fallback_analysis
from backend.gemini_service import GeminiServiceError, _TopLevelJsonFieldScanner
from backend.schemas import RegeneratedSectionOutput


class _MockGeminiSuccess:
    def analyze_request(self, client_request: str, *, use_web_research: bool = True):
        res = run_fallback_analysis(client_request)
        res.metadata.engine = "gemini"
        res.metadata.model = "gemini-3.5-flash-lite"
        res.metadata.fallback_reason = ""
        return res

    def analyze_request_stream(self, client_request: str, *, use_web_research: bool = True):
        res = self.analyze_request(client_request, use_web_research=use_web_research)
        yield {"event": "stage", "data": {"stage": "connecting", "message": "Reading client request…"}}
        yield {
            "event": "partial",
            "data": {
                "project_type": res.project_type,
                "confirmed_requirements": [c.model_dump() for c in res.confirmed_requirements],
            },
        }
        yield {"event": "result", "data": res.model_dump()}

    def regenerate_brief_section(self, req):
        return RegeneratedSectionOutput(
            content="Not specified (client confirmation required for timeline)",
            is_unresolved=True,
        )


class _MockGeminiFailing:
    def __init__(self, code: str, message: str, status_code: int = 504):
        self.code = code
        self.message = message
        self.status_code = status_code

    def analyze_request(self, client_request: str, *, use_web_research: bool = True):
        raise GeminiServiceError(self.code, self.message, status_code=self.status_code, retryable=True)

    def analyze_request_stream(self, client_request: str, *, use_web_research: bool = True):
        yield {"event": "stage", "data": {"stage": "connecting", "message": "Reading client request…"}}
        raise GeminiServiceError(self.code, self.message, status_code=self.status_code, retryable=True)

    def regenerate_brief_section(self, req):
        raise GeminiServiceError(self.code, self.message, status_code=self.status_code, retryable=True)


def _cfg(api_key: str = "test-key") -> AppConfig:
    return AppConfig(
        gemini_api_key=api_key,
        gemini_model="gemini-3.5-flash-lite",
        thinking_level="low",
        flask_env="test",
        port=5000,
        enable_web_research=True,
    )


def test_health_never_exposes_api_key():
    app = create_app(config=_cfg("super-secret-do-not-leak"), analyzer_service=_MockGeminiSuccess())
    client = app.test_client()
    resp = client.get("/api/health")
    assert resp.status_code == 200
    data = resp.get_json()
    assert data["status"] == "ok"
    assert data["ai_configured"] is True
    assert data["model"] == "gemini-3.5-flash-lite"
    assert "super-secret-do-not-leak" not in resp.get_data(as_text=True)


def test_analyze_rejects_empty_and_overlong_input():
    app = create_app(config=_cfg(), analyzer_service=_MockGeminiSuccess())
    client = app.test_client()

    r_empty = client.post("/api/analyze", json={"client_request": "   "})
    assert r_empty.status_code == 400
    assert r_empty.get_json()["error"] == "EMPTY_INPUT"

    r_long = client.post("/api/analyze", json={"client_request": "x" * 12500})
    assert r_long.status_code == 400
    assert r_long.get_json()["error"] == "INPUT_TOO_LONG"


def test_analyze_does_not_silently_convert_timeout_to_fallback():
    call_counter = {"count": 0}

    class _CountingGemini(_MockGeminiSuccess):
        def analyze_request(self, client_request: str, *, use_web_research: bool = True):
            call_counter["count"] += 1
            return super().analyze_request(client_request, use_web_research=use_web_research)

    app_ok = create_app(config=_cfg(), analyzer_service=_CountingGemini())
    resp_ok = app_ok.test_client().post(
        "/api/analyze", json={"client_request": "Create an e-commerce website."}
    )
    assert resp_ok.status_code == 200
    body_ok = resp_ok.get_json()
    assert body_ok["metadata"]["engine"] == "gemini"
    assert call_counter["count"] == 1
    assert body_ok["confirmed_requirements"][0]["evidence_verified"] is True
    assert body_ok["confirmed_requirements"][0]["start_offset"] >= 0

    app_timeout = create_app(
        config=_cfg(),
        analyzer_service=_MockGeminiFailing("API_TIMEOUT", "Request timed out.", status_code=504),
    )
    resp_err = app_timeout.test_client().post(
        "/api/analyze", json={"client_request": "Create an e-commerce website."}
    )
    assert resp_err.status_code == 504
    err_data = resp_err.get_json()
    assert err_data["error"] == "API_TIMEOUT"
    assert err_data["fallback_available"] is True

    # Explicit opt-in fallback works cleanly when requested
    resp_fb = app_timeout.test_client().post(
        "/api/analyze",
        json={"client_request": "Create an e-commerce website.", "use_fallback": True},
    )
    assert resp_fb.status_code == 200
    assert resp_fb.get_json()["metadata"]["engine"] == "fallback"


def test_analyze_stream_emits_stage_partial_and_result():
    app = create_app(config=_cfg(), analyzer_service=_MockGeminiSuccess())
    resp = app.test_client().post(
        "/api/analyze/stream", json={"client_request": "Create a website."}
    )
    assert resp.status_code == 200
    body = resp.get_data(as_text=True)
    assert "event: stage" in body
    assert "event: partial" in body
    assert "event: result" in body


def test_analyze_stream_emits_explicit_error_event():
    app = create_app(
        config=_cfg(),
        analyzer_service=_MockGeminiFailing("API_TIMEOUT", "Timed out.", status_code=504),
    )
    resp = app.test_client().post(
        "/api/analyze/stream", json={"client_request": "Create a website."}
    )
    assert resp.status_code == 200
    body = resp.get_data(as_text=True)
    assert "event: error" in body
    assert '"fallback_available": true' in body


def test_incremental_json_field_scanner():
    scanner = _TopLevelJsonFieldScanner()
    sample = '{"project_type": "Website", "confirmed_requirements": [{"requirement": "Build site, fast", "evidence_quote": "site"}], "brief_draft": {"timeline": "Not specified"}}'
    found = {}
    for i in range(0, len(sample), 11):
        for k, v in scanner.feed(sample[i : i + 11]):
            found[k] = v
    assert found["project_type"] == "Website"
    assert len(found["confirmed_requirements"]) == 1
    assert found["brief_draft"]["timeline"] == "Not specified"


def test_regenerate_section_endpoint():
    app = create_app(config=_cfg(), analyzer_service=_MockGeminiSuccess())
    resp = app.test_client().post(
        "/api/regenerate-section",
        json={
            "section_key": "timeline",
            "original_request": "Create a website.",
            "current_brief": {"project_title": "Website", "timeline": "Old"},
        },
    )
    assert resp.status_code == 200
    data = resp.get_json()
    assert data["section_key"] == "timeline"
    assert data["is_unresolved"] is True
    assert "Not specified" in data["content"]
