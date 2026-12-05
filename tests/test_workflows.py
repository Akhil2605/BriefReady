"""Backend tests for grounded workflow category detection, validation, and API endpoint."""

from __future__ import annotations

from pathlib import Path

from backend.app import create_app
from backend.config import AppConfig
from backend.fallback_engine import run_fallback_analysis
from backend.gemini_service import GeminiServiceError
from backend.schemas import (
    SlimWorkflowEdge,
    SlimWorkflowItem,
    SlimWorkflowNode,
    SlimWorkflowsOutput,
    WorkflowGenerationRequest,
)
from backend.workflow_engine import (
    build_fallback_workflows,
    detect_supported_categories,
    hydrate_and_validate_workflows,
)


def _req_from_text(text: str) -> WorkflowGenerationRequest:
    analysis = run_fallback_analysis(text)
    return WorkflowGenerationRequest(
        original_request=analysis.original_request,
        project_type=analysis.project_type,
        confirmed_requirements=[c.model_dump() for c in analysis.confirmed_requirements],
        unclear_statements=[u.model_dump() for u in analysis.unclear_statements],
        missing_information=[m.model_dump() for m in analysis.missing_information],
        pending_decisions=[d.model_dump() for d in analysis.pending_decisions],
        deliverables=[d.model_dump() for d in analysis.deliverables],
        project_brief=analysis.project_brief.model_dump(),
    )


def test_supported_categories_only_match_available_project_info() -> None:
    thin_req = _req_from_text("Create a website.")
    thin_cats = {c.category: c.supported for c in detect_supported_categories(thin_req)}
    assert thin_cats["project_lifecycle"] is True
    assert thin_cats["decision"] is True
    assert thin_cats["user_journey"] is False
    assert thin_cats["business_process"] is False
    assert thin_cats["development"] is False

    rich_req = _req_from_text("Create an online clothing store with customer login and UPI payments.")
    rich_cats = {c.category: c.supported for c in detect_supported_categories(rich_req)}
    assert rich_cats["project_lifecycle"] is True
    assert rich_cats["user_journey"] is True
    assert rich_cats["business_process"] is True
    assert rich_cats["development"] is True
    assert rich_cats["decision"] is True


def test_workflow_validation_strips_fabricated_quotes_and_unstated_industry() -> None:
    req = _req_from_text("Create an e-commerce website.")
    slim = SlimWorkflowsOutput(
        workflows=[
            SlimWorkflowItem(
                category="user_journey",
                title="Customer Purchase Flow",
                description="E-commerce checkout steps",
                nodes=[
                    SlimWorkflowNode(
                        id="n1",
                        type="start",
                        title="Shopper Opens Site",
                        description="Visits site",
                        status="confirmed",
                        evidence_refs=["Create an e-commerce website."],
                    ),
                    SlimWorkflowNode(
                        id="n2",
                        type="process",
                        title="Browse Clothing Rack",
                        description="Pick clothing sizes",
                        status="confirmed",
                        evidence_refs=["Invented quote not in input"],
                    ),
                    SlimWorkflowNode(
                        id="n3",
                        type="decision",
                        title="Checkout Details Confirmed?",
                        description="Verify payment",
                        status="missing",
                    ),
                    SlimWorkflowNode(
                        id="n4",
                        type="end",
                        title="Order Submitted",
                        description="Finish",
                        status="pending",
                    ),
                ],
                edges=[
                    SlimWorkflowEdge(source="n1", target="n2", label="Open"),
                    SlimWorkflowEdge(source="n2", target="n3", label="Select"),
                    SlimWorkflowEdge(source="n3", target="n4", label="Yes", branch="yes"),
                    SlimWorkflowEdge(source="n3", target="n2", label="No", branch="no"),
                    SlimWorkflowEdge(source="n999", target="n4", label="Dangling"),
                ],
            )
        ]
    )
    workflows, notes = hydrate_and_validate_workflows(slim, req, {"user_journey"})
    assert len(workflows) == 1
    uj = workflows[0]
    n2 = next(n for n in uj.nodes if n.id == "n2")
    assert n2.status != "confirmed"
    assert n2.evidence_refs == []
    assert all(e.source != "n999" for e in uj.edges)
    assert len(uj.decision_branches) == 1
    assert any("Downgraded" in note or "Removed unverified" in note for note in notes)


def test_fallback_workflows_include_decision_branches_and_dependencies() -> None:
    req = _req_from_text("Develop a student attendance management application using Python and SQLite.")
    cats = [c.category for c in detect_supported_categories(req) if c.supported]
    wfs = build_fallback_workflows(req, cats)
    assert any(wf.category == "development" for wf in wfs)
    for wf in wfs:
        node_ids = {n.id for n in wf.nodes}
        assert len(node_ids) == len(wf.nodes)
        for edge in wf.edges:
            assert edge.source in node_ids and edge.target in node_ids
        assert len(wf.decision_branches) >= 1


def test_workflow_endpoint_explicit_error_and_fallback_mode() -> None:
    class FailingWorkflowService:
        def analyze_request(self, client_request: str, *, use_web_research: bool = True):
            raise RuntimeError("unused")

        def generate_workflows(self, req: WorkflowGenerationRequest):
            raise GeminiServiceError("API_TIMEOUT", "Workflow request timed out.", status_code=504, retryable=True)

    cfg = AppConfig(
        gemini_api_key="AIzaDummyKeyForTestOnly",
        gemini_model="gemini-3.5-flash-lite",
        thinking_level="low",
        flask_env="development",
        port=5000,
        enable_web_research=False,
    )
    app = create_app(config=cfg, analyzer_service=FailingWorkflowService())
    client = app.test_client()

    payload = _req_from_text("Create an e-commerce website.").model_dump()
    res_err = client.post("/api/workflows/generate", json=payload)
    assert res_err.status_code == 504
    err_body = res_err.get_json()
    assert err_body["error"] == "API_TIMEOUT"
    assert err_body["fallback_available"] is True

    payload["use_fallback"] = True
    res_fb = client.post("/api/workflows/generate", json=payload)
    assert res_fb.status_code == 200
    fb_body = res_fb.get_json()
    assert fb_body["engine"] == "fallback"
    assert len(fb_body["workflows"]) >= 2


def test_no_image_generation_apis_used() -> None:
    for rel in ("backend/gemini_service.py", "backend/workflow_engine.py", "backend/app.py"):
        src = Path(rel).read_text(encoding="utf-8").lower()
        assert "imagen" not in src
        assert "generate_images" not in src
        assert "dall-e" not in src
