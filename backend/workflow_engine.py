"""Workflow category detection, deterministic fallback builder, and validation.

Generates structured workflow JSON strictly grounded in existing BriefReady
analysis data and original client request evidence. Never invents unrelated
industries, features, or unstated implementation claims.
"""

from __future__ import annotations

import re
from typing import Any

from backend.schemas import (
    SlimWorkflowItem,
    SlimWorkflowsOutput,
    WorkflowCategoryAvailability,
    WorkflowCategoryId,
    WorkflowDecisionBranch,
    WorkflowDefinition,
    WorkflowEdge,
    WorkflowEdgeBranch,
    WorkflowGenerationRequest,
    WorkflowNode,
)
from backend.validator import _INDUSTRY_VERTICAL_TERMS

CATEGORY_LABELS: dict[WorkflowCategoryId, str] = {
    "project_lifecycle": "Project Lifecycle",
    "user_journey": "User Journey",
    "business_process": "Business Process",
    "development": "Development",
    "decision": "Decision Gates",
}

_USER_JOURNEY_RE = re.compile(
    r"\b(?:user|customer|client portal|buyer|shopper|browse|cart|checkout|purchase|"
    r"login|sign\s*up|register|dashboard|patient|doctor|student|teacher|"
    r"attendance|booking|search|profile|portal|store|e-?commerce)\b",
    re.IGNORECASE,
)

_BUSINESS_PROCESS_RE = re.compile(
    r"\b(?:e-?commerce|store|shop|payment|upi|stripe|paypal|razorpay|checkout|order|"
    r"hospital|clinic|patient|doctor|attendance|report|admin|management|"
    r"inventory|shipping|billing|invoice|approval|compliance)\b",
    re.IGNORECASE,
)

_DEVELOPMENT_RE = re.compile(
    r"\b(?:python|sqlite|postgres|postgresql|mysql|mongodb|react|next\.?js|flask|"
    r"django|fastapi|node\.?js|api|fhir|oauth|jwt|authentication|login|payment|"
    r"upi|database|schema|hosting|deploy|integration|dashboard|application|system)\b",
    re.IGNORECASE,
)


def _str_field(item: dict[str, Any], key: str, default: str = "") -> str:
    val = item.get(key)
    return val.strip() if isinstance(val, str) else default


def _extract_valid_evidence(refs: list[str], original_request: str) -> list[str]:
    lower_req = original_request.lower()
    valid: list[str] = []
    seen: set[str] = set()
    for quote in refs:
        cleaned = quote.strip()
        if not cleaned:
            continue
        if cleaned.lower() in lower_req and cleaned.lower() not in seen:
            seen.add(cleaned.lower())
            valid.append(cleaned)
    return valid


def _has_unstated_industry(text: str, original_request: str) -> bool:
    req_lower = original_request.lower()
    txt_lower = text.lower()
    for term in _INDUSTRY_VERTICAL_TERMS:
        if re.search(rf"\b{re.escape(term)}\b", txt_lower) and not re.search(
            rf"\b{re.escape(term)}\b", req_lower
        ):
            return True
    return False


def detect_supported_categories(
    req: WorkflowGenerationRequest,
) -> list[WorkflowCategoryAvailability]:
    """Determine which workflow categories have real support in the client request & analysis."""
    text = f"{req.original_request} {req.project_type}"
    gap_count = (
        len(req.unclear_statements)
        + len(req.missing_information)
        + len(req.pending_decisions)
    )
    tech_spec = str(req.project_brief.get("technical_requirements", "")).strip()
    has_tech_brief = bool(tech_spec and tech_spec.lower() != "not specified")

    user_supported = bool(_USER_JOURNEY_RE.search(text))
    biz_supported = bool(_BUSINESS_PROCESS_RE.search(text))
    dev_supported = bool(_DEVELOPMENT_RE.search(text) or has_tech_brief)
    dec_supported = gap_count > 0

    return [
        WorkflowCategoryAvailability(
            category="project_lifecycle",
            label=CATEGORY_LABELS["project_lifecycle"],
            supported=True,
            reason="Supported by confirmed request scope and clarification milestones.",
        ),
        WorkflowCategoryAvailability(
            category="user_journey",
            label=CATEGORY_LABELS["user_journey"],
            supported=user_supported,
            reason=(
                "Supported by explicit user roles or interactive flows in the request."
                if user_supported
                else "Not generated because no specific end-user roles or UI interactions were stated."
            ),
        ),
        WorkflowCategoryAvailability(
            category="business_process",
            label=CATEGORY_LABELS["business_process"],
            supported=biz_supported,
            reason=(
                "Supported by operational, transactional, or organizational steps in the request."
                if biz_supported
                else "Not generated because no operational, commerce, or administrative workflow was described."
            ),
        ),
        WorkflowCategoryAvailability(
            category="development",
            label=CATEGORY_LABELS["development"],
            supported=dev_supported,
            reason=(
                "Supported by stated technical stack, system modules, or integration requirements."
                if dev_supported
                else "Not generated because no technical architecture, stack, or integration details were specified."
            ),
        ),
        WorkflowCategoryAvailability(
            category="decision",
            label=CATEGORY_LABELS["decision"],
            supported=dec_supported,
            reason=(
                "Supported by unresolved questions, unclear phrases, and pending client sign-offs."
                if dec_supported
                else "No pending clarification gates identified."
            ),
        ),
    ]


def validate_and_normalize_workflow(
    raw: SlimWorkflowItem | WorkflowDefinition,
    req: WorkflowGenerationRequest,
) -> tuple[WorkflowDefinition, list[str]]:
    """Validate IDs, evidence grounding, dependencies, and decision branches."""
    notes: list[str] = []
    seen_ids: set[str] = set()
    valid_nodes: list[WorkflowNode] = []
    valid_req_ids = {
        _str_field(r, "id")
        for r in (
            req.confirmed_requirements
            + req.unclear_statements
            + req.missing_information
            + req.pending_decisions
        )
        if _str_field(r, "id")
    }

    for idx, node in enumerate(raw.nodes, start=1):
        nid = re.sub(r"[^a-zA-Z0-9_-]", "-", node.id.strip()) or f"{raw.category}-n{idx}"
        if nid in seen_ids:
            nid = f"{nid}-{idx}"
        seen_ids.add(nid)

        title = node.title.strip() or f"Step {idx}"
        desc = node.description.strip() or "Derived from project request review."
        status = node.status

        if status == "confirmed" and _has_unstated_industry(f"{title} {desc}", req.original_request):
            status = "pending"
            notes.append(f"Downgraded node '{title}' from confirmed to pending (unstated domain term).")

        ev_refs = _extract_valid_evidence(list(node.evidence_refs), req.original_request)
        if len(ev_refs) < len(node.evidence_refs):
            notes.append(f"Removed unverified evidence quotes on node '{title}'.")

        req_refs = [r.strip() for r in node.requirement_refs if r.strip() and (not valid_req_ids or r.strip() in valid_req_ids or r.strip().lower().startswith(("req-", "unc-", "mis-", "dec-")))]

        if status == "confirmed" and not ev_refs and not req_refs:
            # Check if any confirmed requirement quote appears for fallback grounding.
            if node.type not in ("start", "end"):
                status = "pending"

        valid_nodes.append(
            WorkflowNode(
                id=nid,
                type=node.type,
                title=title,
                description=desc,
                status=status,
                requirement_refs=req_refs,
                evidence_refs=ev_refs,
                dependencies=[],
                decision_branch=getattr(node, "decision_branch", None),
            )
        )

    node_map = {n.id: n for n in valid_nodes}
    valid_edges: list[WorkflowEdge] = []
    seen_edge_pairs: set[tuple[str, str, str]] = set()

    for idx, edge in enumerate(raw.edges, start=1):
        src = edge.source.strip()
        tgt = edge.target.strip()
        if src not in node_map or tgt not in node_map or src == tgt:
            continue
        label = edge.label.strip()
        branch: WorkflowEdgeBranch = edge.branch
        if branch == "default":
            low = label.lower()
            if low.startswith("yes"):
                branch = "yes"
            elif low.startswith("no"):
                branch = "no"
        pair_key = (src, tgt, label.lower())
        if pair_key in seen_edge_pairs:
            continue
        seen_edge_pairs.add(pair_key)
        eid = getattr(edge, "id", "") or f"{raw.category}-e{idx}"
        valid_edges.append(
            WorkflowEdge(id=eid, source=src, target=tgt, label=label, branch=branch)
        )

    # Populate node dependencies from validated incoming edges and summarize decision branches.
    incoming: dict[str, list[str]] = {n.id: [] for n in valid_nodes}
    outgoing: dict[str, list[WorkflowEdge]] = {n.id: [] for n in valid_nodes}
    for e in valid_edges:
        incoming[e.target].append(node_map[e.source].title)
        outgoing[e.source].append(e)

    decision_branches: list[dict[str, str]] = []
    for n in valid_nodes:
        n.dependencies = list(dict.fromkeys(incoming[n.id]))
        if n.type == "decision":
            outs = outgoing[n.id]
            yes_edge = next((o for o in outs if o.branch == "yes" or o.label.lower().startswith("yes")), None)
            no_edge = next((o for o in outs if o.branch == "no" or o.label.lower().startswith("no")), None)
            yes_tgt = node_map[yes_edge.target].title if yes_edge and yes_edge.target in node_map else ""
            no_tgt = node_map[no_edge.target].title if no_edge and no_edge.target in node_map else ""
            n.decision_branch = WorkflowDecisionBranch(
                condition=n.title,
                yes_target=yes_tgt,
                no_target=no_tgt,
            )
            decision_branches.append(
                {
                    "node_id": n.id,
                    "question": n.title,
                    "yes_label": yes_edge.label if yes_edge and yes_edge.label else (f"Yes -> {yes_tgt}" if yes_tgt else "Yes"),
                    "no_label": no_edge.label if no_edge and no_edge.label else (f"No -> {no_tgt}" if no_tgt else "No"),
                }
            )

    return (
        WorkflowDefinition(
            category=raw.category,
            title=raw.title.strip() or CATEGORY_LABELS[raw.category],
            description=raw.description.strip() or f"{CATEGORY_LABELS[raw.category]} derived from analyzed scope.",
            nodes=valid_nodes,
            edges=valid_edges,
            decision_branches=decision_branches,
        ),
        notes,
    )


def hydrate_and_validate_workflows(
    slim: SlimWorkflowsOutput,
    req: WorkflowGenerationRequest,
    supported_ids: set[WorkflowCategoryId],
) -> tuple[list[WorkflowDefinition], list[str]]:
    """Keep only supported categories and validate every node/edge against the original request."""
    all_notes: list[str] = []
    by_cat: dict[WorkflowCategoryId, WorkflowDefinition] = {}
    for item in slim.workflows:
        if item.category not in supported_ids:
            continue
        if len(item.nodes) < 2:
            continue
        wf, notes = validate_and_normalize_workflow(item, req)
        all_notes.extend(notes)
        by_cat[wf.category] = wf

    # Fill any supported category Gemini omitted using deterministic synthesis.
    missing_cats = [cid for cid in supported_ids if cid not in by_cat]
    if missing_cats:
        for fb in build_fallback_workflows(req, missing_cats):
            by_cat[fb.category] = fb

    ordered: list[WorkflowDefinition] = []
    for cat in ("project_lifecycle", "user_journey", "business_process", "development", "decision"):
        if cat in by_cat:
            ordered.append(by_cat[cat])
    return ordered, all_notes


def build_fallback_workflows(
    req: WorkflowGenerationRequest,
    categories: list[WorkflowCategoryId],
) -> list[WorkflowDefinition]:
    """Deterministically build grounded workflow graphs strictly from existing analysis facts."""
    confirmed = req.confirmed_requirements
    unclear = req.unclear_statements
    missing = req.missing_information
    pending = req.pending_decisions

    first_quote = _str_field(confirmed[0], "evidence_quote") if confirmed else ""
    first_req_id = _str_field(confirmed[0], "id") if confirmed else ""
    has_gaps = bool(unclear or missing or pending)

    results: list[WorkflowDefinition] = []

    if "project_lifecycle" in categories:
        nodes = [
            WorkflowNode(
                id="lc-start",
                type="start",
                title="Client Request Received",
                description=f"Initial scope captured for {req.project_type or 'requested project'}.",
                status="confirmed" if first_quote else "pending",
                requirement_refs=[first_req_id] if first_req_id else [],
                evidence_refs=[first_quote] if first_quote else [],
            ),
            WorkflowNode(
                id="lc-confirmed",
                type="process",
                title="Confirm Explicit Scope",
                description=(
                    "; ".join(_str_field(c, "requirement") for c in confirmed[:3])
                    or "Confirm baseline scope directly with client."
                ),
                status="confirmed" if confirmed else "missing",
                requirement_refs=[_str_field(c, "id") for c in confirmed[:3] if _str_field(c, "id")],
                evidence_refs=[_str_field(c, "evidence_quote") for c in confirmed[:2] if _str_field(c, "evidence_quote")],
            ),
            WorkflowNode(
                id="lc-gate",
                type="decision",
                title="All Critical Scope Clear?",
                description=(
                    f"{len(unclear)} unclear phrase(s), {len(missing)} missing item(s), "
                    f"and {len(pending)} pending decision(s) need review."
                    if has_gaps
                    else "Verify client readiness for delivery planning."
                ),
                status="unclear" if unclear else ("missing" if missing else "pending"),
                requirement_refs=[
                    _str_field(x, "id")
                    for x in (unclear[:1] + missing[:1] + pending[:1])
                    if _str_field(x, "id")
                ],
                evidence_refs=[_str_field(u, "phrase") for u in unclear[:2] if _str_field(u, "phrase")],
            ),
            WorkflowNode(
                id="lc-clarify",
                type="process",
                title="Resolve Ambiguities & Gaps",
                description=(
                    ", ".join(_str_field(m, "topic") for m in missing[:3])
                    or "Clarify open scope questions with client."
                ),
                status="missing" if missing else "pending",
                requirement_refs=[_str_field(m, "id") for m in missing[:3] if _str_field(m, "id")],
            ),
            WorkflowNode(
                id="lc-build",
                type="process",
                title="Approve Brief & Deliverables",
                description="Finalize approved brief fields and begin agreed deliverables.",
                status="pending",
                requirement_refs=[_str_field(d, "id") for d in pending[:2] if _str_field(d, "id")],
            ),
            WorkflowNode(
                id="lc-end",
                type="end",
                title="Ready for Delivery",
                description="Sign-off complete; work proceeds against confirmed scope.",
                status="pending",
            ),
        ]
        edges = [
            WorkflowEdge(id="lc-e1", source="lc-start", target="lc-confirmed", label="Analyze request"),
            WorkflowEdge(id="lc-e2", source="lc-confirmed", target="lc-gate", label="Review gaps"),
            WorkflowEdge(id="lc-e3", source="lc-gate", target="lc-build", label="Yes", branch="yes"),
            WorkflowEdge(id="lc-e4", source="lc-gate", target="lc-clarify", label="No (clarify first)", branch="no"),
            WorkflowEdge(id="lc-e5", source="lc-clarify", target="lc-build", label="Scope signed off"),
            WorkflowEdge(id="lc-e6", source="lc-build", target="lc-end", label="Complete"),
        ]
        wf, _ = validate_and_normalize_workflow(
            WorkflowDefinition(
                category="project_lifecycle",
                title="Project Lifecycle Workflow",
                description="End-to-end progression from raw request review through clarification and approved build.",
                nodes=nodes,
                edges=edges,
            ),
            req,
        )
        results.append(wf)

    if "user_journey" in categories:
        low_req = req.original_request.lower()
        has_login = "login" in low_req or "account" in low_req or "auth" in low_req
        has_checkout = any(k in low_req for k in ("cart", "purchase", "checkout", "payment", "upi", "order", "e-commerce", "store"))
        has_dash = "dashboard" in low_req or "attendance" in low_req or "hospital" in low_req
        u_nodes = [
            WorkflowNode(
                id="uj-start",
                type="start",
                title="User Enters Platform",
                description="User accesses the requested entry point.",
                status="confirmed" if first_quote else "pending",
                evidence_refs=[first_quote] if first_quote else [],
            )
        ]
        u_edges: list[WorkflowEdge] = []
        prev_id = "uj-start"
        if has_login:
            u_nodes.append(
                WorkflowNode(
                    id="uj-auth",
                    type="decision",
                    title="Authenticated Session Valid?",
                    description="Verify user login credentials before protected actions.",
                    status="confirmed",
                    evidence_refs=[q for q in ("customer login", "login") if q in low_req][:1],
                )
            )
            u_edges.append(WorkflowEdge(id="uj-e1", source=prev_id, target="uj-auth", label="Open app"))
            u_nodes.append(
                WorkflowNode(
                    id="uj-signin",
                    type="process",
                    title="Complete User Login",
                    description="User authenticates via requested login flow.",
                    status="confirmed" if "login" in low_req else "missing",
                )
            )
            u_edges.append(WorkflowEdge(id="uj-e2", source="uj-auth", target="uj-signin", label="No (sign in)", branch="no"))
            u_edges.append(WorkflowEdge(id="uj-e3", source="uj-auth", target="uj-action", label="Yes", branch="yes"))
            u_edges.append(WorkflowEdge(id="uj-e4", source="uj-signin", target="uj-action", label="Authenticated"))
        else:
            u_nodes.append(
                WorkflowNode(
                    id="uj-role-gate",
                    type="decision",
                    title="User Roles & Flows Confirmed?",
                    description="Verify which user roles and step-by-step permissions are required.",
                    status="missing" if missing else "pending",
                    requirement_refs=[_str_field(m, "id") for m in missing[:1] if _str_field(m, "id")],
                )
            )
            u_nodes.append(
                WorkflowNode(
                    id="uj-role-clarify",
                    type="process",
                    title="Clarify User Personas",
                    description="Confirm target user groups and permitted actions with client.",
                    status="missing",
                )
            )
            u_edges.append(WorkflowEdge(id="uj-e1", source=prev_id, target="uj-role-gate", label="Check roles"))
            u_edges.append(WorkflowEdge(id="uj-e2", source="uj-role-gate", target="uj-action", label="Yes", branch="yes"))
            u_edges.append(WorkflowEdge(id="uj-e3", source="uj-role-gate", target="uj-role-clarify", label="No (roles missing)", branch="no"))
            u_edges.append(WorkflowEdge(id="uj-e4", source="uj-role-clarify", target="uj-action", label="Roles confirmed"))

        action_title = (
            "Browse & Select Items"
            if has_checkout
            else ("Access Role Workspace" if has_dash else "Use Primary Feature")
        )
        u_nodes.append(
            WorkflowNode(
                id="uj-action",
                type="process",
                title=action_title,
                description="; ".join(_str_field(c, "requirement") for c in confirmed[:2]) or "Core user task from request.",
                status="confirmed" if confirmed else "pending",
                requirement_refs=[_str_field(c, "id") for c in confirmed[:2] if _str_field(c, "id")],
                evidence_refs=[_str_field(c, "evidence_quote") for c in confirmed[:2] if _str_field(c, "evidence_quote")],
            )
        )

        if has_checkout:
            u_nodes.append(
                WorkflowNode(
                    id="uj-pay",
                    type="decision",
                    title="Checkout & Payment Confirmed?",
                    description=(
                        "Verify stated payment method and checkout status."
                        if "upi" in low_req or "payment" in low_req
                        else "Payment method and checkout rules require client confirmation."
                    ),
                    status="confirmed" if ("upi" in low_req or "payment" in low_req) else "missing",
                    evidence_refs=[q for q in ("UPI payments", "purchase them", "add products to their cart") if q.lower() in low_req][:2],
                )
            )
            u_edges.append(WorkflowEdge(id="uj-e5", source="uj-action", target="uj-pay", label="Proceed"))
            u_edges.append(WorkflowEdge(id="uj-e6", source="uj-pay", target="uj-end", label="Yes (success)", branch="yes"))
            u_nodes.append(
                WorkflowNode(
                    id="uj-retry",
                    type="process",
                    title="Resolve Payment / Cart Issue",
                    description="Handle declined transaction or missing checkout input.",
                    status="pending",
                )
            )
            u_edges.append(WorkflowEdge(id="uj-e7", source="uj-pay", target="uj-retry", label="No", branch="no"))
            u_edges.append(WorkflowEdge(id="uj-e8", source="uj-retry", target="uj-end", label="Completed / exit"))
        else:
            u_edges.append(WorkflowEdge(id="uj-e5", source="uj-action", target="uj-end", label="Task complete"))

        u_nodes.append(
            WorkflowNode(
                id="uj-end",
                type="end",
                title="User Goal Completed",
                description="User finishes the primary journey supported by the request.",
                status="pending",
            )
        )
        wf, _ = validate_and_normalize_workflow(
            WorkflowDefinition(
                category="user_journey",
                title="User Journey Workflow",
                description="Interactive user flow constructed strictly from user actions stated in the client request.",
                nodes=u_nodes,
                edges=u_edges,
            ),
            req,
        )
        results.append(wf)

    if "business_process" in categories:
        b_nodes = [
            WorkflowNode(
                id="bp-start",
                type="start",
                title="Transaction / Request Initiated",
                description="Operational event begins from client-described system behavior.",
                status="confirmed" if first_quote else "pending",
                evidence_refs=[first_quote] if first_quote else [],
            ),
            WorkflowNode(
                id="bp-validate",
                type="process",
                title="Process Core Operation",
                description="; ".join(_str_field(c, "requirement") for c in confirmed[:2]) or "Execute primary business action.",
                status="confirmed" if confirmed else "pending",
                requirement_refs=[_str_field(c, "id") for c in confirmed[:2] if _str_field(c, "id")],
                evidence_refs=[_str_field(c, "evidence_quote") for c in confirmed[:2] if _str_field(c, "evidence_quote")],
            ),
            WorkflowNode(
                id="bp-rules",
                type="decision",
                title="Operational Rules Defined?",
                description=(
                    "; ".join(_str_field(m, "topic") for m in missing[:2])
                    if missing
                    else "Confirm data handling and exception policies."
                ),
                status="missing" if missing else "pending",
                requirement_refs=[_str_field(m, "id") for m in missing[:2] if _str_field(m, "id")],
            ),
            WorkflowNode(
                id="bp-policy",
                type="process",
                title="Await Business Policy Approval",
                description="Capture missing fulfillment, role permission, or compliance policies.",
                status="pending",
                requirement_refs=[_str_field(p, "id") for p in pending[:2] if _str_field(p, "id")],
            ),
            WorkflowNode(
                id="bp-end",
                type="end",
                title="Record & Complete Process",
                description="Operational record saved and status reported.",
                status="pending",
            ),
        ]
        b_edges = [
            WorkflowEdge(id="bp-e1", source="bp-start", target="bp-validate", label="Receive input"),
            WorkflowEdge(id="bp-e2", source="bp-validate", target="bp-rules", label="Check rules"),
            WorkflowEdge(id="bp-e3", source="bp-rules", target="bp-end", label="Yes", branch="yes"),
            WorkflowEdge(id="bp-e4", source="bp-rules", target="bp-policy", label="No (rules missing)", branch="no"),
            WorkflowEdge(id="bp-e5", source="bp-policy", target="bp-end", label="Rules approved"),
        ]
        wf, _ = validate_and_normalize_workflow(
            WorkflowDefinition(
                category="business_process",
                title="Business Process Workflow",
                description="Operational flow highlighting confirmed actions vs unconfirmed business rules.",
                nodes=b_nodes,
                edges=b_edges,
            ),
            req,
        )
        results.append(wf)

    if "development" in categories:
        tech_text = str(req.project_brief.get("technical_requirements", "Not specified")).strip()
        d_nodes = [
            WorkflowNode(
                id="dev-start",
                type="start",
                title="Technical Scope Review",
                description="Review stated platform, stack, and integration requirements.",
                status="confirmed" if tech_text.lower() != "not specified" else "missing",
            ),
            WorkflowNode(
                id="dev-stack",
                type="decision",
                title="Stack & Integrations Approved?",
                description=(
                    f"Technical details noted: {tech_text}"
                    if tech_text.lower() != "not specified"
                    else "Hosting, database, and external API selections need approval."
                ),
                status="confirmed" if tech_text.lower() != "not specified" else "pending",
                requirement_refs=[_str_field(p, "id") for p in pending[:1] if _str_field(p, "id")],
            ),
            WorkflowNode(
                id="dev-decide",
                type="process",
                title="Finalize Stack / Integration Choice",
                description="Resolve open architecture or third-party integration decisions before coding.",
                status="pending",
                requirement_refs=[_str_field(p, "id") for p in pending[:2] if _str_field(p, "id")],
            ),
            WorkflowNode(
                id="dev-impl",
                type="process",
                title="Implement & Verify Core Modules",
                description="Build modules strictly aligned with confirmed requirements and run acceptance checks.",
                status="confirmed" if confirmed else "pending",
                requirement_refs=[_str_field(c, "id") for c in confirmed[:2] if _str_field(c, "id")],
            ),
            WorkflowNode(
                id="dev-end",
                type="end",
                title="Deployment Readiness",
                description="Verified build ready for client acceptance.",
                status="pending",
            ),
        ]
        d_edges = [
            WorkflowEdge(id="dev-e1", source="dev-start", target="dev-stack", label="Audit specs"),
            WorkflowEdge(id="dev-e2", source="dev-stack", target="dev-impl", label="Yes", branch="yes"),
            WorkflowEdge(id="dev-e3", source="dev-stack", target="dev-decide", label="No (pending decision)", branch="no"),
            WorkflowEdge(id="dev-e4", source="dev-decide", target="dev-impl", label="Confirmed"),
            WorkflowEdge(id="dev-e5", source="dev-impl", target="dev-end", label="Tests pass"),
        ]
        wf, _ = validate_and_normalize_workflow(
            WorkflowDefinition(
                category="development",
                title="Development Workflow",
                description="Engineering sequence linking stated technical requirements to pending build decisions.",
                nodes=d_nodes,
                edges=d_edges,
            ),
            req,
        )
        results.append(wf)

    if "decision" in categories:
        top_unclear = _str_field(unclear[0], "phrase") if unclear else ""
        top_missing = _str_field(missing[0], "topic") if missing else ""
        top_pending = _str_field(pending[0], "decision") if pending else ""

        g_nodes = [
            WorkflowNode(
                id="dec-start",
                type="start",
                title="Ambiguity & Gap Triage",
                description="Evaluate unresolved statements and missing scope before development commits.",
                status="unclear" if top_unclear else "missing",
                evidence_refs=[top_unclear] if top_unclear else [],
            ),
            WorkflowNode(
                id="dec-q1",
                type="decision",
                title=(
                    f"Clarified '{top_unclear}' criteria?"
                    if top_unclear
                    else (f"Resolved {top_missing}?" if top_missing else "All Open Scope Approved?")
                ),
                description=(
                    _str_field(unclear[0], "clarification_required")
                    if unclear
                    else (_str_field(missing[0], "why_needed") if missing else "Confirm scope sign-off.")
                ),
                status="unclear" if unclear else "missing",
                requirement_refs=[
                    _str_field(unclear[0], "id")
                    if unclear
                    else (_str_field(missing[0], "id") if missing else "")
                ],
                evidence_refs=[top_unclear] if top_unclear else [],
            ),
            WorkflowNode(
                id="dec-ask1",
                type="process",
                title="Send Clarification Questions",
                description=(
                    f"Gather measurable criteria for {top_unclear or top_missing}."
                ),
                status="missing",
            ),
            WorkflowNode(
                id="dec-q2",
                type="decision",
                title=top_pending[:48] + ("..." if len(top_pending) > 48 else "") if top_pending else "Client Approved Final Brief?",
                description=(
                    _str_field(pending[0], "options_or_context")
                    if pending
                    else "Client reviews updated project brief and deliverables."
                ),
                status="pending",
                requirement_refs=[_str_field(pending[0], "id")] if pending else [],
            ),
            WorkflowNode(
                id="dec-hold",
                type="process",
                title="Hold Scope Sign-Off",
                description="Document pending option owner and pause dependent build tasks.",
                status="pending",
            ),
            WorkflowNode(
                id="dec-end",
                type="end",
                title="Baseline Scope Locked",
                description="Decisions documented; project brief updated cleanly.",
                status="confirmed" if not has_gaps else "pending",
            ),
        ]
        g_edges = [
            WorkflowEdge(id="dec-e1", source="dec-start", target="dec-q1", label="Review gap"),
            WorkflowEdge(id="dec-e2", source="dec-q1", target="dec-q2", label="Yes", branch="yes"),
            WorkflowEdge(id="dec-e3", source="dec-q1", target="dec-ask1", label="No (needs answer)", branch="no"),
            WorkflowEdge(id="dec-e4", source="dec-ask1", target="dec-q2", label="Response received"),
            WorkflowEdge(id="dec-e5", source="dec-q2", target="dec-end", label="Yes (approved)", branch="yes"),
            WorkflowEdge(id="dec-e6", source="dec-q2", target="dec-hold", label="No (defer)", branch="no"),
        ]
        wf, _ = validate_and_normalize_workflow(
            WorkflowDefinition(
                category="decision",
                title="Decision Workflow",
                description="Yes/No clarification gates separating confirmed facts from client sign-off items.",
                nodes=g_nodes,
                edges=g_edges,
            ),
            req,
        )
        results.append(wf)

    return results
