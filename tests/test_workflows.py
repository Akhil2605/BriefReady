"""Backend unit and integration tests for BriefReady grounded workflows."""

from __future__ import annotations

import pathlib

import pytest

from backend.app import create_app
from backend.config import AppConfig
from backend.fallback_engine import run_fallback_analysis
from backend.schemas import (
    SlimWorkflowEdge,
    SlimWorkflowItem,
    SlimWorkflowNode,
    SlimWorkflowsOutput,
    WorkflowDefinition,
    WorkflowEdge,
    WorkflowGenerationRequest,
    WorkflowNode,
)
from backend.workflow_engine import (
    WorkflowValidationError,
    build_fallback_workflows,
    build_status_lookup,
    compute_node_status,
    detect_supported_categories,
    hydrate_and_validate_workflows,
    validate_and_normalize_workflow,
    validate_workflow_graph,
)


def _req_from_text(text: str) -> WorkflowGenerationRequest:
    analysis = run_fallback_analysis(text)
    return WorkflowGenerationRequest(
        original_request=analysis.original_request,
        project_type=analysis.project_type,
        confirmed_requirements=[c.model_dump() for c in analysis.confirmed_requirements],
        unclear_statements=[u.model_dump() for u in analysis.unclear_statements],
        missing_information=[m.model_dump() for m in analysis.missing_information],
        pending_decisions=[p.model_dump() for p in analysis.pending_decisions],
        deliverables=[d.model_dump() for d in analysis.deliverables],
        project_brief=analysis.project_brief.model_dump(),
        use_fallback=False,
    )


def test_supported_categories_only_match_available_project_info() -> None:
    ecom_req = _req_from_text(
        "I want an e-commerce website with customer login, shopping cart, and checkout."
    )
    ecom_cats = {c.category: c.supported for c in detect_supported_categories(ecom_req)}
    assert ecom_cats["project_lifecycle"] is True
    assert ecom_cats["user_journey"] is True
    assert ecom_cats["business_process"] is True
    assert ecom_cats["decision"] is True

    no_decisions_req = WorkflowGenerationRequest(
        original_request="Build a static informational page with contact address.",
        project_type="Website Development",
        confirmed_requirements=[
            {
                "id": "req-1",
                "requirement": "Include contact address",
                "evidence_quote": "contact address",
            }
        ],
        unclear_statements=[],
        missing_information=[],
        pending_decisions=[],
    )
    no_dec_cats = {c.category: c.supported for c in detect_supported_categories(no_decisions_req)}
    assert no_dec_cats["project_lifecycle"] is True
    assert no_dec_cats["decision"] is False
    assert no_dec_cats["user_journey"] is False
    assert no_dec_cats["business_process"] is False
    assert no_dec_cats["development"] is False

    tech_req = _req_from_text(
        "Create a Python web app for student attendance tracking with SQLite database."
    )
    tech_cats = {c.category: c.supported for c in detect_supported_categories(tech_req)}
    assert tech_cats["development"] is True


def test_status_inheritance_priority_and_user_node_exemption() -> None:
    req = WorkflowGenerationRequest(
        original_request="Build an e-commerce storefront with login.",
        project_type="E-Commerce Website",
        confirmed_requirements=[
            {"id": "req-1", "requirement": "Storefront", "evidence_quote": "e-commerce storefront"},
            {"id": "req-2", "requirement": "Login", "evidence_quote": "login"},
        ],
        unclear_statements=[
            {"id": "unc-1", "phrase": "modern UI", "why_ambiguous": "Subjective", "clarification_required": "Define UI"}
        ],
        missing_information=[
            {"id": "mis-1", "topic": "Shipping rules", "why_needed": "Checkout cost", "impact": "Critical"}
        ],
        pending_decisions=[
            {"id": "dec-1", "decision": "Choose payment gateway", "options_or_context": "Razorpay vs Stripe", "owner": "Client"}
        ],
    )
    status_lookup, _ = build_status_lookup(req)

    assert compute_node_status(["req-1"], status_lookup) == "confirmed"
    assert compute_node_status(["req-1", "dec-1"], status_lookup) == "assumed"
    assert compute_node_status(["req-1", "dec-1", "unc-1"], status_lookup) == "unclear"
    assert compute_node_status(["req-1", "dec-1", "unc-1", "mis-1"], status_lookup) == "missing"
    # User-added nodes are exempt from reference-derived inheritance.
    assert (
        compute_node_status(["mis-1"], status_lookup, is_user=True, current_status="custom")
        == "custom"
    )


def test_workflow_validator_rejects_all_invalid_graphs() -> None:
    req = _req_from_text("Create an e-commerce website with login.")
    status_lookup, _ = build_status_lookup(req)
    valid_ids = set(status_lookup.keys())
    any_ref = next(iter(valid_ids))

    # 1. Duplicate node ID
    dup_wf = WorkflowDefinition(
        category="project_lifecycle",
        title="Dup",
        description="Dup",
        nodes=[
            WorkflowNode(id="n1", type="start", title="Start", description="S", requirement_refs=[any_ref]),
            WorkflowNode(id="n1", type="end", title="End", description="E", requirement_refs=[any_ref]),
        ],
        edges=[WorkflowEdge(id="e1", source="n1", target="n1", label="Next")],
    )
    with pytest.raises(WorkflowValidationError, match="Duplicate node ID"):
        validate_workflow_graph(dup_wf, valid_ids)

    # 2. Dangling edge
    dangling_wf = WorkflowDefinition(
        category="project_lifecycle",
        title="Dangling",
        description="Dangling",
        nodes=[
            WorkflowNode(id="n1", type="start", title="Start", description="S", requirement_refs=[any_ref]),
            WorkflowNode(id="n2", type="end", title="End", description="E", requirement_refs=[any_ref]),
        ],
        edges=[
            WorkflowEdge(id="e1", source="n1", target="n2", label="Go"),
            WorkflowEdge(id="e2", source="n999", target="n2", label="Broken"),
        ],
    )
    with pytest.raises(WorkflowValidationError, match="non-existent node"):
        validate_workflow_graph(dangling_wf, valid_ids)

    # 3. Decision with only 1 branch
    bad_decision_wf = WorkflowDefinition(
        category="project_lifecycle",
        title="OneBranch",
        description="OneBranch",
        nodes=[
            WorkflowNode(id="n1", type="start", title="Start", description="S", requirement_refs=[any_ref]),
            WorkflowNode(id="n2", type="decision", title="Approved?", description="D", requirement_refs=[any_ref]),
            WorkflowNode(id="n3", type="end", title="End", description="E", requirement_refs=[any_ref]),
        ],
        edges=[
            WorkflowEdge(id="e1", source="n1", target="n2", label="To gate"),
            WorkflowEdge(id="e2", source="n2", target="n3", label="Yes", branch="yes"),
        ],
    )
    with pytest.raises(WorkflowValidationError, match="exactly 2 outgoing edges"):
        validate_workflow_graph(bad_decision_wf, valid_ids)

    # 4. Non-user node without a valid analysis item reference
    unref_wf = WorkflowDefinition(
        category="project_lifecycle",
        title="NoRef",
        description="NoRef",
        nodes=[
            WorkflowNode(id="n1", type="start", title="Start", description="S", requirement_refs=[any_ref]),
            WorkflowNode(id="n2", type="process", title="Invented", description="No ref", requirement_refs=[]),
            WorkflowNode(id="n3", type="end", title="End", description="E", requirement_refs=[any_ref]),
        ],
        edges=[
            WorkflowEdge(id="e1", source="n1", target="n2", label="Go"),
            WorkflowEdge(id="e2", source="n2", target="n3", label="Done"),
        ],
    )
    with pytest.raises(WorkflowValidationError, match="does not reference a real analysis item"):
        validate_workflow_graph(unref_wf, valid_ids)

    # 5. Exceeding 25 nodes
    many_nodes = [
        WorkflowNode(id="n1", type="start", title="Start", description="S", requirement_refs=[any_ref]),
        *[
            WorkflowNode(id=f"p{i}", type="process", title=f"Step {i}", description="P", requirement_refs=[any_ref])
            for i in range(2, 26)
        ],
        WorkflowNode(id="n26", type="end", title="End", description="E", requirement_refs=[any_ref]),
    ]
    many_edges = [
        WorkflowEdge(id="e1", source="n1", target="p2", label="Next"),
        *[
            WorkflowEdge(id=f"e{i}", source=f"p{i}", target=f"p{i+1}", label="Next")
            for i in range(2, 25)
        ],
        WorkflowEdge(id="e25", source="p25", target="n26", label="End"),
    ]
    with pytest.raises(WorkflowValidationError, match="maximum of 25 nodes"):
        validate_workflow_graph(
            WorkflowDefinition(
                category="project_lifecycle",
                title="TooLarge",
                description="26 nodes",
                nodes=many_nodes,
                edges=many_edges,
            ),
            valid_ids,
        )

    # 6. Orphan node & missing start/end
    orphan_wf = WorkflowDefinition(
        category="project_lifecycle",
        title="Orphan",
        description="Orphan",
        nodes=[
            WorkflowNode(id="n1", type="start", title="Start", description="S", requirement_refs=[any_ref]),
            WorkflowNode(id="n2", type="process", title="Orphan", description="Isolated", requirement_refs=[any_ref]),
            WorkflowNode(id="n3", type="end", title="End", description="E", requirement_refs=[any_ref]),
        ],
        edges=[WorkflowEdge(id="e1", source="n1", target="n3", label="Direct")],
    )
    with pytest.raises(WorkflowValidationError, match="orphan node"):
        validate_workflow_graph(orphan_wf, valid_ids)


def test_workflow_validation_strips_fabricated_quotes_and_drops_unref_nodes() -> None:
    req = _req_from_text("Create an e-commerce website.")
    status_lookup, _ = build_status_lookup(req)
    confirmed_id = next(
        k for k, v in status_lookup.items() if v == "confirmed"
    )
    gap_id = next(
        k for k, v in status_lookup.items() if v in ("missing", "unclear", "assumed")
    )

    slim = SlimWorkflowsOutput(
        workflows=[
            SlimWorkflowItem(
                category="user_journey",
                title="Customer Purchase Flow",
                description="E-commerce steps",
                nodes=[
                    SlimWorkflowNode(
                        id="n1",
                        type="start",
                        title="Shopper Opens Site",
                        description="Visits storefront",
                        requirement_refs=[confirmed_id],
                        evidence_refs=["Create an e-commerce website."],
                    ),
                    SlimWorkflowNode(
                        id="n2",
                        type="process",
                        title="Browse Clothing Rack",
                        description="Pick clothing sizes",
                        requirement_refs=[confirmed_id],
                        evidence_refs=["Invented quote not in input"],
                    ),
                    SlimWorkflowNode(
                        id="n_unref",
                        type="process",
                        title="Unreferenced Bonus Step",
                        description="No analysis link",
                        requirement_refs=["fake-999"],
                        evidence_refs=[],
                    ),
                    SlimWorkflowNode(
                        id="n3",
                        type="decision",
                        title="Checkout Details Confirmed?",
                        description="Verify payment rules",
                        requirement_refs=[confirmed_id, gap_id],
                    ),
                    SlimWorkflowNode(
                        id="n4",
                        type="end",
                        title="Order Submitted",
                        description="Finish flow",
                        requirement_refs=[gap_id],
                    ),
                ],
                edges=[
                    SlimWorkflowEdge(source="n1", target="n2", label="Open"),
                    SlimWorkflowEdge(source="n2", target="n3", label="Select"),
                    SlimWorkflowEdge(source="n3", target="n4", label="Yes", branch="yes"),
                    SlimWorkflowEdge(source="n3", target="n2", label="No", branch="no"),
                    SlimWorkflowEdge(source="n2", target="n_unref", label="Drop"),
                ],
            )
        ]
    )
    workflows, notes = hydrate_and_validate_workflows(slim, req, {"user_journey"})
    assert len(workflows) == 1
    wf = workflows[0]
    by_id = {n.id: n for n in wf.nodes}
    # Unreferenced AI node is dropped.
    assert "n_unref" not in by_id
    # Node statuses are computed in Python, ignoring any absent model status.
    assert by_id["n1"].status == "confirmed"
    # Node 2 references unstated "Clothing" term -> downgraded from confirmed to assumed, fabricated quote stripped.
    assert by_id["n2"].status != "confirmed"
    assert "Invented quote not in input" not in by_id["n2"].evidence_refs
    # Node 3 references confirmed + gap_id -> inherits gap status, never confirmed.
    assert by_id["n3"].status in ("missing", "unclear", "assumed")
    assert any("Unverified" in n or "unverified" in n or "Dropped" in n for n in notes)


def test_fallback_workflows_include_decision_branches_and_dependencies() -> None:
    req = _req_from_text(
        "Online clothing store with customer login, cart, and UPI payments."
    )
    categories = detect_supported_categories(req)
    supported_ids = [c.category for c in categories if c.supported]
    wfs = build_fallback_workflows(req, supported_ids)
    assert len(wfs) >= 2
    status_lookup, _ = build_status_lookup(req)
    valid_ids = set(status_lookup.keys())

    for wf in wfs:
        validate_workflow_graph(wf, valid_ids)
        decisions = [n for n in wf.nodes if n.type == "decision"]
        assert decisions, f"{wf.category} missing decision nodes"
        for d in decisions:
            outs = [e for e in wf.edges if e.source == d.id]
            assert len(outs) == 2
            assert any(e.branch == "yes" for e in outs)
            assert any(e.branch == "no" for e in outs)
        end_nodes = [n for n in wf.nodes if n.type == "end"]
        assert end_nodes and all(e.dependencies for e in end_nodes)


def test_workflow_endpoint_explicit_error_validation_422_and_call_counter(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    req_data = _req_from_text("Create an e-commerce website with customer login.")
    from backend import gemini_service

    def _new_client_app():
        app = create_app(
            AppConfig(
                gemini_api_key="test-key",
                gemini_model="gemini-3.5-flash-lite",
                thinking_level="low",
                flask_env="testing",
                port=5000,
                enable_web_research=False,
            )
        )
        return app.test_client()

    # 1. Explicit upstream API timeout -> error status, no silent fallback
    class TimeoutClient:
        class _Interactions:
            calls = 0

            def create(self, **kwargs):  # type: ignore[no-untyped-def]
                self.calls += 1
                raise TimeoutError("timed out")

        interactions = _Interactions()

    monkeypatch.setattr(gemini_service.genai, "Client", lambda **kwargs: TimeoutClient())
    resp = _new_client_app().post("/api/workflows/generate", json=req_data.model_dump())
    assert resp.status_code == 504
    body = resp.get_json()
    assert body["error"] == "API_TIMEOUT"
    assert body["fallback_available"] is True

    # 2. Invalid graph from Gemini -> HTTP 422 WORKFLOW_VALIDATION_FAILED (never renders invalid graph)
    class BadGraphClient:
        class _Interactions:
            def create(self, **kwargs):  # type: ignore[no-untyped-def]
                class FakeResp:
                    output_text = (
                        '{"workflows":[{"category":"project_lifecycle","title":"Bad","description":"Bad",'
                        '"nodes":[{"id":"s","type":"start","title":"Start","description":"S","requirement_refs":["'
                        + str(req_data.confirmed_requirements[0]["id"])
                        + '"],"evidence_refs":[]}],'
                        '"edges":[]}]}'
                    )

                return FakeResp()

        interactions = _Interactions()

    monkeypatch.setattr(gemini_service.genai, "Client", lambda **kwargs: BadGraphClient())
    bad_resp = _new_client_app().post("/api/workflows/generate", json=req_data.model_dump())
    assert bad_resp.status_code == 422
    assert bad_resp.get_json()["error"] == "WORKFLOW_VALIDATION_FAILED"

    # 3. Valid Gemini graph -> single Gemini call, server-derived statuses
    first_conf = str(req_data.confirmed_requirements[0]["id"])
    first_mis = str(req_data.missing_information[0]["id"])

    class ValidGraphClient:
        class _Interactions:
            calls = 0

            def create(self, **kwargs):  # type: ignore[no-untyped-def]
                self.calls += 1

                class FakeResp:
                    output_text = (
                        '{"workflows":[{"category":"project_lifecycle","title":"Lifecycle","description":"Desc",'
                        '"nodes":['
                        f'{{"id":"n1","type":"start","title":"Start","description":"S","requirement_refs":["{first_conf}"],"evidence_refs":[]}},'
                        f'{{"id":"n2","type":"decision","title":"Ready?","description":"D","requirement_refs":["{first_mis}"],"evidence_refs":[]}},'
                        f'{{"id":"n3","type":"process","title":"Clarify","description":"C","requirement_refs":["{first_mis}"],"evidence_refs":[]}},'
                        f'{{"id":"n4","type":"end","title":"Done","description":"E","requirement_refs":["{first_conf}"],"evidence_refs":[]}}'
                        '],"edges":['
                        '{"source":"n1","target":"n2","label":"Check","branch":"default"},'
                        '{"source":"n2","target":"n4","label":"Yes","branch":"yes"},'
                        '{"source":"n2","target":"n3","label":"No","branch":"no"},'
                        '{"source":"n3","target":"n4","label":"Resolved","branch":"default"}'
                        ']}]}'
                    )

                return FakeResp()

        interactions = _Interactions()

    counter_client = ValidGraphClient()
    monkeypatch.setattr(gemini_service.genai, "Client", lambda **kwargs: counter_client)
    ok_client = _new_client_app()
    ok_payload = req_data.model_dump()
    ok_resp = ok_client.post("/api/workflows/generate", json=ok_payload)
    assert ok_resp.status_code == 200
    assert counter_client.interactions.calls == 1
    returned_nodes = {n["id"]: n for n in ok_resp.get_json()["workflows"][0]["nodes"]}
    assert returned_nodes["n1"]["status"] == "confirmed"
    assert returned_nodes["n2"]["status"] == "missing"

    # 4. Explicit offline fallback succeeds cleanly with zero Gemini calls
    fb_payload = req_data.model_dump()
    fb_payload["use_fallback"] = True
    fb_resp = ok_client.post("/api/workflows/generate", json=fb_payload)
    assert fb_resp.status_code == 200
    assert fb_resp.get_json()["engine"] == "fallback"
    assert counter_client.interactions.calls == 1


def test_no_image_generation_apis_used() -> None:
    root = pathlib.Path(__file__).resolve().parent.parent
    banned = ("generate_images", "imagen", "dall-e", "dall_e")
    for folder in ("backend", "frontend/src"):
        for path in (root / folder).rglob("*"):
            if path.is_file() and path.suffix in {".py", ".ts", ".tsx"}:
                content = path.read_text(encoding="utf-8").lower()
                for token in banned:
                    assert token not in content, f"Forbidden image token {token} found in {path}"
