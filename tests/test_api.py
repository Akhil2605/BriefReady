"""Flask API endpoint tests covering validation, health, analysis, and error fallback."""

from backend.app import create_app
from backend.config import AppConfig
from backend.fallback_engine import run_fallback_analysis
from backend.gemini_service import GeminiServiceError
from backend.schemas import RegeneratedSectionOutput


class _MockGeminiSuccess:
    def analyze_request(self, client_request: str, *, use_web_research: bool = False):
        res = run_fallback_analysis(client_request)
        res.metadata.engine = "gemini"
        res.metadata.model = "gemini-4-hydrogen"
        res.metadata.fallback_reason = ""
        return res

    def regenerate_brief_section(self, req):
        return RegeneratedSectionOutput(
            content="Not specified (client confirmation required for timeline)",
            is_unresolved=True,
        )


class _MockGeminiFailing:
    def __init__(self, code: str, message: str):
        self.code = code
        self.message = message

    def analyze_request(self, client_request: str, *, use_web_research: bool = False):
        raise GeminiServiceError(self.code, self.message, status_code=502)

    def regenerate_brief_section(self, req):
        raise GeminiServiceError(self.code, self.message, status_code=502)


def _cfg(api_key: str = "test-key") -> AppConfig:
    return AppConfig(
        gemini_api_key=api_key,
        gemini_model="gemini-4-hydrogen",
        thinking_level="high",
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
    assert data["model"] == "gemini-4-hydrogen"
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


def test_analyze_success_and_quota_error_fallback():
    app_ok = create_app(config=_cfg(), analyzer_service=_MockGeminiSuccess())
    resp_ok = app_ok.test_client().post(
        "/api/analyze", json={"client_request": "Build a modern website quickly."}
    )
    assert resp_ok.status_code == 200
    body_ok = resp_ok.get_json()
    assert body_ok["metadata"]["engine"] == "gemini"
    assert body_ok["original_request"] == "Build a modern website quickly."

    app_quota = create_app(
        config=_cfg(),
        analyzer_service=_MockGeminiFailing("QUOTA_EXCEEDED", "Quota exceeded."),
    )
    resp_quota = app_quota.test_client().post(
        "/api/analyze", json={"client_request": "Build a modern website quickly."}
    )
    assert resp_quota.status_code == 200
    body_quota = resp_quota.get_json()
    assert body_quota["metadata"]["engine"] == "fallback"
    assert "QUOTA_EXCEEDED" in body_quota["metadata"]["fallback_reason"]


def test_analyze_missing_key_uses_fallback():
    app = create_app(config=_cfg(api_key=""))
    resp = app.test_client().post(
        "/api/analyze", json={"client_request": "Build a modern website quickly."}
    )
    assert resp.status_code == 200
    data = resp.get_json()
    assert data["metadata"]["engine"] == "fallback"
    assert data["metadata"]["model"] == "deterministic-fallback"


def test_regenerate_section_endpoint():
    app = create_app(config=_cfg(), analyzer_service=_MockGeminiSuccess())
    resp = app.test_client().post(
        "/api/regenerate-section",
        json={
            "section_key": "timeline",
            "original_request": "Build a modern website quickly.",
            "current_brief": {"project_title": "Website", "timeline": "Old"},
        },
    )
    assert resp.status_code == 200
    data = resp.get_json()
    assert data["section_key"] == "timeline"
    assert data["is_unresolved"] is True
    assert "Not specified" in data["content"]
