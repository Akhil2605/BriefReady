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
    WorkflowNodeSource,
    WorkflowNodeStatus,
)
from backend.validator import _INDUSTRY_VERTICAL_TERMS

MAX_WORKFLOW_NODES = 25


class WorkflowValidationError(Exception):
    """Raised when a workflow graph violates structural or grounding invariants."""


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
    tech_spec = str(req.project_brief.get("technical_requirements", "")).strip()
    has_tech_brief = bool(tech_spec and tech_spec.lower() != "not specified")

    user_supported = bool(_USER_JOURNEY_RE.search(text))
    biz_supported = bool(_BUSINESS_PROCESS_RE.search(text))
    dev_supported = bool(_DEVELOPMENT_RE.search(text) or has_tech_brief)
    dec_supported = len(req.pending_decisions) > 0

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
                "Supported by pending client decisions requiring sign-off."
                if dec_supported
                else "Not generated because no pending client decisions were identified."
            ),
        ),
    ]


def build_status_lookup(
    req: WorkflowGenerationRequest,
) -> tuple[dict[str, WorkflowNodeStatus], dict[str, str]]:
    """Map every real analysis item ID to its canonical status and verified evidence quote."""
    status_lookup: dict[str, WorkflowNodeStatus] = {}
    evidence_lookup: dict[str, str] = {}

    for item in req.confirmed_requirements:
        iid = _str_field(item, "id")
        if not iid:
            continue
        explicit = _str_field(item, "status").lower()
        if explicit in ("confirmed", "unclear", "missing", "assumed"):
            status_lookup[iid] = explicit  # type: ignore[assignment]
        elif item.get("evidence_verified") is False:
            status_lookup[iid] = "assumed"
        else:
            status_lookup[iid] = "confirmed"
        quote = _str_field(item, "evidence_quote")
        if quote and item.get("evidence_verified") is not False:
            evidence_lookup[iid] = quote

    for item in req.unclear_statements:
        iid = _str_field(item, "id")
        if not iid:
            continue
        explicit = _str_field(item, "status").lower()
        status_lookup[iid] = (
            explicit  # type: ignore[assignment]
            if explicit in ("confirmed", "unclear", "missing", "assumed")
            else "unclear"
        )
        phrase = _str_field(item, "phrase")
        if phrase:
            evidence_lookup[iid] = phrase

    for item in req.missing_information:
        iid = _str_field(item, "id")
        if not iid:
            continue
        explicit = _str_field(item, "status").lower()
        status_lookup[iid] = (
            explicit  # type: ignore[assignment]
            if explicit in ("confirmed", "unclear", "missing", "assumed")
            else "missing"
        )

    for item in req.pending_decisions:
        iid = _str_field(item, "id")
        if not iid:
            continue
        explicit = _str_field(item, "status").lower()
        status_lookup[iid] = (
            explicit  # type: ignore[assignment]
            if explicit in ("confirmed", "unclear", "missing", "assumed")
            else "assumed"
        )

    return status_lookup, evidence_lookup


def compute_node_status(
    requirement_refs: list[str],
    status_lookup: dict[str, WorkflowNodeStatus],
    *,
    is_user: bool = False,
    current_status: WorkflowNodeStatus = "assumed",
) -> WorkflowNodeStatus:
    """Compute node status deterministically: Missing > Unclear > Assumed > Confirmed."""
    if is_user:
        return current_status

    resolved = [status_lookup[r] for r in requirement_refs if r in status_lookup]
    if not resolved:
        return "assumed"
    if any(s == "missing" for s in resolved):
        return "missing"
    if any(s == "unclear" for s in resolved):
        return "unclear"
    if any(s in ("assumed", "pending") for s in resolved):
        return "assumed"
    return "confirmed"


def validate_workflow_graph(
    workflow: WorkflowDefinition,
    valid_req_ids: set[str],
    *,
    strict_refs: bool = True,
) -> None:
    """Strictly validate structural and grounding invariants on a workflow graph."""
    if len(workflow.nodes) > MAX_WORKFLOW_NODES:
        raise WorkflowValidationError(
            f"Workflow '{workflow.title}' exceeds the maximum of {MAX_WORKFLOW_NODES} nodes ({len(workflow.nodes)} found)."
        )
    if len(workflow.nodes) < 2:
        raise WorkflowValidationError(
            f"Workflow '{workflow.title}' must contain at least 2 nodes (start and end)."
        )

    node_ids: set[str] = set()
    for node in workflow.nodes:
        nid = node.id.strip()
        if not nid:
            raise WorkflowValidationError(f"Workflow '{workflow.title}' contains a node with an empty ID.")
        if nid in node_ids:
            raise WorkflowValidationError(f"Duplicate node ID '{nid}' in workflow '{workflow.title}'.")
        node_ids.add(nid)

    if strict_refs:
        for node in workflow.nodes:
            if getattr(node, "source", "ai") == "user":
                continue
            if not any(ref in valid_req_ids for ref in node.requirement_refs):
                raise WorkflowValidationError(
                    f"Node '{node.title}' does not reference a real analysis item."
                )

    starts = [n for n in workflow.nodes if n.type == "start"]
    ends = [n for n in workflow.nodes if n.type == "end"]
    if len(starts) != 1:
        raise WorkflowValidationError(
            f"Workflow '{workflow.title}' must have exactly 1 start node (found {len(starts)})."
        )
    if len(ends) < 1:
        raise WorkflowValidationError(
            f"Workflow '{workflow.title}' must have at least 1 end node."
        )

    outgoing: dict[str, list[WorkflowEdge]] = {nid: [] for nid in node_ids}
    incoming: dict[str, list[WorkflowEdge]] = {nid: [] for nid in node_ids}
    undirected: dict[str, set[str]] = {nid: set() for nid in node_ids}

    for edge in workflow.edges:
        src = edge.source.strip()
        tgt = edge.target.strip()
        if src not in node_ids or tgt not in node_ids:
            raise WorkflowValidationError(
                f"Edge '{edge.id}' references non-existent node ('{src}' -> '{tgt}')."
            )
        if src == tgt:
            raise WorkflowValidationError(f"Edge '{edge.id}' creates an invalid self-loop on '{src}'.")
        outgoing[src].append(edge)
        incoming[tgt].append(edge)
        undirected[src].add(tgt)
        undirected[tgt].add(src)

    orphans = [n.id for n in workflow.nodes if not outgoing[n.id] and not incoming[n.id]]
    if orphans:
        raise WorkflowValidationError(
            f"Workflow '{workflow.title}' contains orphan node(s): {', '.join(orphans)}."
        )

    visited: set[str] = set()
    stack = [starts[0].id]
    while stack:
        cur = stack.pop()
        if cur in visited:
            continue
        visited.add(cur)
        stack.extend(undirected[cur] - visited)
    disconnected = [n.id for n in workflow.nodes if n.id not in visited]
    if disconnected:
        raise WorkflowValidationError(
            f"Workflow '{workflow.title}' has disconnected node(s): {', '.join(disconnected)}."
        )

    for node in workflow.nodes:
        if node.type == "decision":
            outs = outgoing[node.id]
            if len(outs) != 2:
                raise WorkflowValidationError(
                    f"Decision node '{node.title}' must have exactly 2 outgoing edges (Yes and No), found {len(outs)}."
                )
            has_yes = any(e.label.strip().lower().startswith("yes") or e.branch == "yes" for e in outs)
            has_no = any(e.label.strip().lower().startswith("no") or e.branch == "no" for e in outs)
            if not (has_yes and has_no):
                raise WorkflowValidationError(
                    f"Decision node '{node.title}' must have outgoing edges labelled Yes and No."
                )


def validate_and_normalize_workflow(
    raw: SlimWorkflowItem | WorkflowDefinition,
    req: WorkflowGenerationRequest,
    *,
    source: WorkflowNodeSource = "ai",
    strict: bool = True,
) -> tuple[WorkflowDefinition, list[str]]:
    """Compute node status deterministically, drop ungrounded AI nodes, and enforce strict invariants."""
    notes: list[str] = []
    status_lookup, evidence_lookup = build_status_lookup(req)
    valid_req_ids = set(status_lookup.keys())

    if len(raw.nodes) > MAX_WORKFLOW_NODES:
        raise WorkflowValidationError(
            f"Workflow '{raw.category}' exceeds {MAX_WORKFLOW_NODES} nodes ({len(raw.nodes)} provided)."
        )

    raw_seen: set[str] = set()
    raw_node_ids: set[str] = set()
    for node in raw.nodes:
        raw_id = node.id.strip()
        if not raw_id:
            raise WorkflowValidationError(f"Workflow '{raw.category}' has a node with an empty ID.")
        if raw_id in raw_seen:
            raise WorkflowValidationError(f"Duplicate node ID '{raw_id}' in workflow '{raw.category}'.")
        raw_seen.add(raw_id)
        raw_node_ids.add(raw_id)

    for edge in raw.edges:
        src = edge.source.strip()
        tgt = edge.target.strip()
        if src not in raw_node_ids or tgt not in raw_node_ids:
            raise WorkflowValidationError(
                f"Edge '{src} -> {tgt}' points to an unknown node in workflow '{raw.category}'."
            )
        if src == tgt:
            raise WorkflowValidationError(
                f"Edge '{src} -> {tgt}' is a self-loop in workflow '{raw.category}'."
            )

    dropped_ids: set[str] = set()
    valid_nodes: list[WorkflowNode] = []

    for idx, node in enumerate(raw.nodes, start=1):
        nid = node.id.strip() or f"{raw.category}-n{idx}"
        title = node.title.strip() or f"Step {idx}"
        desc = node.description.strip() or "Derived from project request review."
        node_source: WorkflowNodeSource = getattr(node, "source", source)
        is_user = node_source == "user"

        req_refs = [
            r.strip()
            for r in node.requirement_refs
            if r.strip() and (not valid_req_ids or r.strip() in valid_req_ids)
        ]

        if not is_user and source == "ai" and not any(r in valid_req_ids for r in req_refs):
            dropped_ids.add(nid)
            notes.append(f"Dropped unreferenced AI node '{title}' (no valid analysis item ref).")
            continue

        ev_refs = _extract_valid_evidence(list(node.evidence_refs), req.original_request)
        if len(ev_refs) < len(node.evidence_refs):
            notes.append(f"Removed unverified evidence quotes on node '{title}'.")

        if not is_user and not ev_refs:
            inferred_ev = [
                evidence_lookup[r]
                for r in req_refs
                if r in evidence_lookup and evidence_lookup[r]
            ]
            ev_refs = _extract_valid_evidence(inferred_ev, req.original_request)

        status = compute_node_status(
            req_refs,
            status_lookup,
            is_user=is_user,
            current_status=getattr(node, "status", "custom" if is_user else "assumed"),
        )

        if not is_user and status == "confirmed" and _has_unstated_industry(f"{title} {desc}", req.original_request):
            status = "assumed"
            notes.append(f"Downgraded node '{title}' from confirmed to assumed (unstated domain term).")

        valid_nodes.append(
            WorkflowNode(
                id=nid,
                type=node.type,
                title=title,
                description=desc,
                status=status,
                source=node_source,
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
        if src in dropped_ids or tgt in dropped_ids:
            continue
        if src not in node_map or tgt not in node_map or src == tgt:
            raise WorkflowValidationError(
                f"Edge '{src} -> {tgt}' points to an unknown node in workflow '{raw.category}'."
            )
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

    wf = WorkflowDefinition(
        category=raw.category,
        title=raw.title.strip() or CATEGORY_LABELS[raw.category],
        description=raw.description.strip() or f"{CATEGORY_LABELS[raw.category]} derived from analyzed scope.",
        nodes=valid_nodes,
        edges=valid_edges,
        decision_branches=decision_branches,
    )

    if strict:
        validate_workflow_graph(
            wf,
            valid_req_ids,
            strict_refs=(source == "ai" or bool(valid_req_ids)),
        )

    return wf, notes


def hydrate_and_validate_workflows(
    slim: SlimWorkflowsOutput,
    req: WorkflowGenerationRequest,
    supported_ids: set[WorkflowCategoryId],
) -> tuple[list[WorkflowDefinition], list[str]]:
    """Keep only supported categories and enforce strict graph validation before returning."""
    all_notes: list[str] = []
    by_cat: dict[WorkflowCategoryId, WorkflowDefinition] = {}
    for item in slim.workflows:
        if item.category not in supported_ids:
            continue
        wf, notes = validate_and_normalize_workflow(item, req, source="ai", strict=True)
        all_notes.extend(notes)
        by_cat[wf.category] = wf

    if not by_cat:
        raise WorkflowValidationError(
            "Generated workflow output did not match any supported category for this request."
        )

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
    has_gaps = bool(unclear or missing or pending)

    conf_ids = [_str_field(c, "id") for c in confirmed if _str_field(c, "id")]
    unc_ids = [_str_field(u, "id") for u in unclear if _str_field(u, "id")]
    mis_ids = [_str_field(m, "id") for m in missing if _str_field(m, "id")]
    pen_ids = [_str_field(p, "id") for p in pending if _str_field(p, "id")]
    all_ids = conf_ids + unc_ids + mis_ids + pen_ids

    def _refs(*pools: list[str], limit: int = 2) -> list[str]:
        picked: list[str] = []
        for pool in pools:
            for item_id in pool:
                if item_id not in picked:
                    picked.append(item_id)
                if len(picked) >= limit:
                    return picked
        if picked:
            return picked
        return all_ids[:1]

    results: list[WorkflowDefinition] = []

    if "project_lifecycle" in categories:
        nodes = [
            WorkflowNode(
                id="lc-start",
                type="start",
                title="Client Request Received",
                description=f"Initial scope captured for {req.project_type or 'requested project'}.",
                source="fallback",
                requirement_refs=_refs(conf_ids, unc_ids, mis_ids, pen_ids, limit=1),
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
                source="fallback",
                requirement_refs=_refs(conf_ids, mis_ids, unc_ids, limit=3),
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
                source="fallback",
                requirement_refs=_refs(mis_ids[:1], unc_ids[:1], pen_ids[:1], conf_ids[:1], limit=3),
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
                source="fallback",
                requirement_refs=_refs(mis_ids, unc_ids, pen_ids, limit=3),
            ),
            WorkflowNode(
                id="lc-build",
                type="process",
                title="Approve Brief & Deliverables",
                description="Finalize approved brief fields and begin agreed deliverables.",
                source="fallback",
                requirement_refs=_refs(pen_ids, conf_ids, mis_ids, limit=2),
            ),
            WorkflowNode(
                id="lc-end",
                type="end",
                title="Ready for Delivery",
                description="Sign-off complete; work proceeds against confirmed scope.",
                source="fallback",
                requirement_refs=_refs(pen_ids, conf_ids, mis_ids, unc_ids, limit=1),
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
            source="fallback",
            strict=True,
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
                source="fallback",
                requirement_refs=_refs(conf_ids, unc_ids, mis_ids, limit=1),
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
                    source="fallback",
                    requirement_refs=_refs(conf_ids, pen_ids, mis_ids, limit=1),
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
                    source="fallback",
                    requirement_refs=_refs(conf_ids, mis_ids, limit=1),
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
                    source="fallback",
                    requirement_refs=_refs(mis_ids, unc_ids, conf_ids, limit=1),
                )
            )
            u_nodes.append(
                WorkflowNode(
                    id="uj-role-clarify",
                    type="process",
                    title="Clarify User Personas",
                    description="Confirm target user groups and permitted actions with client.",
                    source="fallback",
                    requirement_refs=_refs(mis_ids, pen_ids, conf_ids, limit=1),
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
                source="fallback",
                requirement_refs=_refs(conf_ids, unc_ids, mis_ids, limit=2),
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
                    source="fallback",
                    requirement_refs=_refs(conf_ids if ("upi" in low_req or "payment" in low_req) else mis_ids, pen_ids, conf_ids, limit=2),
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
                    source="fallback",
                    requirement_refs=_refs(pen_ids, mis_ids, conf_ids, limit=1),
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
                source="fallback",
                requirement_refs=_refs(conf_ids, pen_ids, mis_ids, limit=1),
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
            source="fallback",
            strict=True,
        )
        results.append(wf)

    if "business_process" in categories:
        b_nodes = [
            WorkflowNode(
                id="bp-start",
                type="start",
                title="Transaction / Request Initiated",
                description="Operational event begins from client-described system behavior.",
                source="fallback",
                requirement_refs=_refs(conf_ids, unc_ids, mis_ids, limit=1),
                evidence_refs=[first_quote] if first_quote else [],
            ),
            WorkflowNode(
                id="bp-validate",
                type="process",
                title="Process Core Operation",
                description="; ".join(_str_field(c, "requirement") for c in confirmed[:2]) or "Execute primary business action.",
                source="fallback",
                requirement_refs=_refs(conf_ids, unc_ids, limit=2),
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
                source="fallback",
                requirement_refs=_refs(mis_ids, pen_ids, conf_ids, limit=2),
            ),
            WorkflowNode(
                id="bp-policy",
                type="process",
                title="Await Business Policy Approval",
                description="Capture missing fulfillment, role permission, or compliance policies.",
                source="fallback",
                requirement_refs=_refs(pen_ids, mis_ids, limit=2),
            ),
            WorkflowNode(
                id="bp-end",
                type="end",
                title="Record & Complete Process",
                description="Operational record saved and status reported.",
                source="fallback",
                requirement_refs=_refs(pen_ids, conf_ids, mis_ids, limit=1),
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
            source="fallback",
            strict=True,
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
                source="fallback",
                requirement_refs=_refs(conf_ids, mis_ids, limit=1),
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
                source="fallback",
                requirement_refs=_refs(pen_ids, mis_ids, conf_ids, limit=2),
            ),
            WorkflowNode(
                id="dev-decide",
                type="process",
                title="Finalize Stack / Integration Choice",
                description="Resolve open architecture or third-party integration decisions before coding.",
                source="fallback",
                requirement_refs=_refs(pen_ids, mis_ids, limit=2),
            ),
            WorkflowNode(
                id="dev-impl",
                type="process",
                title="Implement & Verify Core Modules",
                description="Build modules strictly aligned with confirmed requirements and run acceptance checks.",
                source="fallback",
                requirement_refs=_refs(conf_ids, pen_ids, limit=2),
            ),
            WorkflowNode(
                id="dev-end",
                type="end",
                title="Deployment Readiness",
                description="Verified build ready for client acceptance.",
                source="fallback",
                requirement_refs=_refs(pen_ids, conf_ids, mis_ids, limit=1),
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
            source="fallback",
            strict=True,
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
                source="fallback",
                requirement_refs=_refs(unc_ids, pen_ids, mis_ids, limit=1),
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
                source="fallback",
                requirement_refs=_refs(unc_ids[:1], mis_ids[:1], pen_ids[:1], limit=1),
                evidence_refs=[top_unclear] if top_unclear else [],
            ),
            WorkflowNode(
                id="dec-ask1",
                type="process",
                title="Send Clarification Questions",
                description=(
                    f"Gather measurable criteria for {top_unclear or top_missing or top_pending}."
                ),
                source="fallback",
                requirement_refs=_refs(mis_ids, unc_ids, pen_ids, limit=1),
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
                source="fallback",
                requirement_refs=_refs(pen_ids, mis_ids, limit=1),
            ),
            WorkflowNode(
                id="dec-hold",
                type="process",
                title="Hold Scope Sign-Off",
                description="Document pending option owner and pause dependent build tasks.",
                source="fallback",
                requirement_refs=_refs(pen_ids, mis_ids, limit=1),
            ),
            WorkflowNode(
                id="dec-end",
                type="end",
                title="Baseline Scope Locked",
                description="Decisions documented; project brief updated cleanly.",
                source="fallback",
                requirement_refs=_refs(pen_ids, conf_ids, unc_ids, limit=1),
            ),
        ]
        g_edges = [
            WorkflowEdge(id="dec-e1", source="dec-start", target="dec-q1", label="Review gap"),
            WorkflowEdge(id="dec-e2", source="dec-q1", target="dec-q2", label="Yes", branch="yes"),
            WorkflowEdge(id="dec-e3", source="dec-q1", target="dec-ask1", label="No (needs answer)", branch="no"),
            WorkflowEdge(id="dec-e4", source="dec-ask1", target="dec-q2", label="Response received"),
            WorkflowEdge(id="dec-e5", source="dec-q2", target="dec-end", label="Yes (approved)", branch="yes"),
            WorkflowEdge(id="dec-e6", source="dec-q2", target="dec-hold", label="No (defer)", branch="no"),
            WorkflowEdge(id="dec-e7", source="dec-hold", target="dec-end", label="Resolved after hold"),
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
            source="fallback",
            strict=True,
        )
        results.append(wf)

    return results
