"""Industry-neutral deterministic rule-based fallback analyzer for BriefReady.

Provides structured triage when Gemini is unavailable or explicitly bypassed via
offline fallback mode. Never invents industry verticals (e.g. clothing),
unmentioned technologies, or fabricated timelines.
"""

from __future__ import annotations

import re

from backend.schemas import (
    AnalysisResult,
    ApplyReplyRequest,
    ClientQuestion,
    ConfirmedRequirement,
    DeliverableItem,
    GeminiExtractionOutput,
    ItemStatus,
    MissingInformation,
    PendingDecision,
    ProjectBrief,
    ProjectRisk,
    UnclearStatement,
)
from backend.validator import (
    _meaningful_tokens,
    is_vague_reply_answer,
    validate_and_build_result,
)

_AMBIGUOUS_PATTERNS: list[tuple[str, str, str]] = [
    (
        r"\bmodern\b",
        "Visual style, typography, color direction, and layout expectations vary widely.",
        "Ask the client for 2-3 visual reference examples or brand guidelines.",
    ),
    (
        r"\bquick(?:ly)?\b|\bfast\b|\basap\b|\bsoon\b",
        "No concrete target launch date, sprint duration, or milestone schedule is defined.",
        "Confirm an exact delivery deadline and any phased launch dates.",
    ),
    (
        r"\battractive\b|\bbeautiful\b|\bgood[- ]looking\b|\bclean\b|\bsleek\b|\bprofessional\b",
        "Aesthetic quality is subjective and cannot be verified without agreed design criteria.",
        "Define brand guidelines, visual constraints, and design review sign-off criteria.",
    ),
    (
        r"\beasy to use\b|\buser[- ]friendly\b|\bintuitive\b|\bsimple\b",
        "Usability depends on target user personas, device types, and accessibility expectations.",
        "Identify target users, primary workflows, and required accessibility/device support.",
    ),
    (
        r"\bscalable\b|\brobust\b|\bsecure\b|\bhigh[- ]performance\b",
        "Non-functional expectations lack measurable traffic, latency, or compliance targets.",
        "Specify expected concurrent users, performance targets, and security requirements.",
    ),
]

_DOMAIN_RULES: list[tuple[str, str]] = [
    (r"\be-?commerce\b|\bonline\s+store\b|\bcart\b|\bpurchase\b|\bcheckout\b|\bproducts?\b", "E-Commerce Website"),
    (r"\bhospital\b|\bclinic\b|\bpatient\b|\bdoctor\b|\bhealthcare\b|\bmedical\b", "Healthcare Management System"),
    (r"\battendance\b|\bstudent\b|\bteacher\b|\bcourse\b|\blearning\b|\beducation\b", "Educational Application"),
    (r"\bmobile app\b|\bandroid\b|\bios\b", "Mobile Application"),
    (r"\bml\b|\bmachine learning\b|\bai\b|\bmodel\b|\bprediction\b", "AI / Machine Learning System"),
    (r"\bwebsite\b|\blanding page\b|\bweb page\b", "Website Development"),
    (r"\bplatform\b|\bdashboard\b|\bportal\b|\bweb app\b|\bsystem\b|\bapplication\b", "Software Application"),
]

_TIMELINE_EXTRACT_RE = re.compile(
    r"(?:within|in|by)\s+(?:\d+|one|two|three|four|five|six|seven|eight|nine|ten|twelve)\s+(?:days?|weeks?|months?|years?|hours?)"
    r"|\b(?:january|february|march|april|may|june|july|august|september|october|november|december)\s+\d{1,2}(?:,\s*\d{4})?\b",
    re.IGNORECASE,
)

_TECH_MENTION_PATTERNS: list[tuple[str, str]] = [
    (r"\bpython\b", "Python"),
    (r"\bsqlite\b", "SQLite"),
    (r"\bpostgresql\b|\bpostgres\b", "PostgreSQL"),
    (r"\bmysql\b", "MySQL"),
    (r"\bmongodb\b", "MongoDB"),
    (r"\breact\b", "React"),
    (r"\bnext\.?js\b", "Next.js"),
    (r"\bdjango\b", "Django"),
    (r"\bflask\b", "Flask"),
    (r"\bfastapi\b", "FastAPI"),
    (r"\bnode\.?js\b", "Node.js"),
    (r"\bupi\b", "UPI"),
    (r"\bstripe\b", "Stripe"),
    (r"\bpaypal\b", "PayPal"),
    (r"\brazorpay\b", "Razorpay"),
    (r"\bfhir\b", "FHIR"),
]


def _detect_project_type(text: str) -> str:
    for pattern, label in _DOMAIN_RULES:
        if re.search(pattern, text, re.IGNORECASE):
            return label
    return "Software Project"


def _extract_sentences(text: str) -> list[str]:
    return [p.strip() for p in re.split(r"(?<=[.!?])\s+|\n+", text) if p.strip()]


def _extract_mentioned_tech(text: str) -> list[str]:
    found: list[str] = []
    for pattern, label in _TECH_MENTION_PATTERNS:
        m = re.search(pattern, text, re.IGNORECASE)
        if m:
            found.append(label)
    return found


def run_fallback_analysis(
    original_request: str,
    *,
    fallback_reason: str = "Basic offline review mode active.",
    web_research_available: bool = False,
) -> AnalysisResult:
    """Analyze client_request deterministically without domain-specific bias or invented facts."""
    lower = original_request.lower()
    project_type = _detect_project_type(original_request)
    sentences = _extract_sentences(original_request)
    mentioned_tech = _extract_mentioned_tech(original_request)

    confirmed: list[ConfirmedRequirement] = []
    unclear: list[UnclearStatement] = []
    missing: list[MissingInformation] = []
    decisions: list[PendingDecision] = []
    questions: list[ClientQuestion] = []
    risks: list[ProjectRisk] = []

    # 1. Core project anchor directly quoted from the request.
    anchor_match = re.search(
        r"\b(?:e-?commerce\s+website|online\s+(?:[a-z]+\s+)?store|hospital\s+management\s+system|"
        r"student\s+attendance(?:\s+management)?\s+(?:platform|application|system)|"
        r"website|web\s*app(?:lication)?|mobile\s+app(?:lication)?|platform|system|portal|application)\b",
        original_request,
        re.IGNORECASE,
    )
    if anchor_match:
        q_span = anchor_match.group(0).strip()
        confirmed.append(
            ConfirmedRequirement(
                id="req-1",
                requirement=f"Build a {q_span.lower()}.",
                evidence_quote=q_span,
                explanation="Core deliverable type explicitly stated in the request.",
            )
        )

    # 2. Extract explicit user/role capabilities ("X can Y" / "users should Y").
    for match in re.finditer(
        r"\b(users?|customers?|visitors?|teachers?|students?|admins?|administrators?|doctors?|patients?|staff)\s+"
        r"(?:can|should|must|will|need\s+to)\s+([^.!?\n]+)",
        original_request,
        re.IGNORECASE,
    ):
        quote = match.group(0).strip()
        confirmed.append(
            ConfirmedRequirement(
                id=f"req-{len(confirmed) + 1}",
                requirement=quote[0].upper() + quote[1:].rstrip(".") + ".",
                evidence_quote=quote,
                explanation=f"Explicit capability stated for {match.group(1).lower()}.",
            )
        )

    # 3. Extract explicit "with ..." feature clauses (e.g., "with customer login and UPI payments", "with doctor and patient dashboards").
    with_match = re.search(
        r"\bwith\s+([^.!?\n]+?)(?=\s+(?:using|within|by|in)\b|[.!?\n]|$)",
        original_request,
        re.IGNORECASE,
    )
    if with_match:
        clause = with_match.group(0).strip()
        parts = [p.strip(" ,.") for p in re.split(r"\s*,\s*|\s+and\s+", with_match.group(1)) if p.strip(" ,.")]
        for part in parts:
            if len(part) >= 3:
                confirmed.append(
                    ConfirmedRequirement(
                        id=f"req-{len(confirmed) + 1}",
                        requirement=f"Include {part}.",
                        evidence_quote=part if part.lower() in lower else clause,
                        explanation="Feature explicitly included in the request.",
                    )
                )

    # 4. Extract explicit technology/platform constraints ("using Python and SQLite", etc.).
    using_match = re.search(r"\busing\s+([^.!?\n]+)", original_request, re.IGNORECASE)
    if using_match:
        clause = using_match.group(0).strip().rstrip(".")
        confirmed.append(
            ConfirmedRequirement(
                id=f"req-{len(confirmed) + 1}",
                requirement=f"Implement {clause}.",
                evidence_quote=clause,
                explanation="Technology constraint explicitly specified by the client.",
            )
        )

    # 5. Concrete timeline extraction.
    tl_match = _TIMELINE_EXTRACT_RE.search(original_request)
    timeline_str = "Not specified"
    if tl_match:
        tl_quote = tl_match.group(0).strip()
        timeline_str = f"{tl_quote} (client-stated target)"
        confirmed.append(
            ConfirmedRequirement(
                id=f"req-{len(confirmed) + 1}",
                requirement=f"Deliver {tl_quote}.",
                evidence_quote=tl_quote,
                explanation="Delivery timeframe explicitly specified in the request.",
            )
        )

    if not confirmed and sentences:
        confirmed.append(
            ConfirmedRequirement(
                id="req-1",
                requirement=f"Scope anchored to submitted request: {project_type}.",
                evidence_quote=sentences[0],
                explanation="Initial request text provided; detailed functional requirements remain unspecified.",
            )
        )

    # 6. Ambiguous wording detection.
    for pattern, why, clar in _AMBIGUOUS_PATTERNS:
        m = re.search(pattern, original_request, re.IGNORECASE)
        if m:
            unclear.append(
                UnclearStatement(
                    id=f"unc-{len(unclear) + 1}",
                    phrase=m.group(0),
                    why_ambiguous=why,
                    clarification_required=clar,
                )
            )

    # 7. Industry-neutral domain gap detection (only tailored to cues present in the request).
    is_ecom = "e-commerce" in project_type.lower() or any(w in lower for w in ("cart", "purchase", "checkout", "store"))
    is_health = "healthcare" in project_type.lower() or any(w in lower for w in ("hospital", "clinic", "patient", "doctor"))
    is_edu = "educational" in project_type.lower() or any(w in lower for w in ("attendance", "student", "teacher"))

    if is_ecom:
        if not re.search(r"\b(product|catalog|category|categories|item|sku|digital|physical)\b", lower):
            missing.append(
                MissingInformation(
                    id=f"mis-{len(missing) + 1}",
                    topic="Product type and catalog structure",
                    why_needed="The request does not state what type of products or services are sold, catalog size, or variants.",
                    impact="Critical",
                )
            )
            questions.append(
                ClientQuestion(
                    id=f"q-{len(questions) + 1}",
                    question="What products or services will the store sell, and how should the catalog be organized?",
                    priority="Critical",
                    addresses="Missing product type and catalog scope",
                )
            )
        if not re.search(r"\b(stripe|paypal|razorpay|payment|payments|upi|card|wallet)\b", lower):
            missing.append(
                MissingInformation(
                    id=f"mis-{len(missing) + 1}",
                    topic="Payment methods and checkout provider",
                    why_needed="Checkout cannot be designed or integrated without knowing supported payment methods and currencies.",
                    impact="Critical",
                )
            )
            decisions.append(
                PendingDecision(
                    id=f"dec-{len(decisions) + 1}",
                    decision="Select payment gateway and supported currencies",
                    options_or_context="Awaiting client preference on payment providers and regional transaction fees.",
                    owner="Client",
                )
            )
            questions.append(
                ClientQuestion(
                    id=f"q-{len(questions) + 1}",
                    question="Which payment methods and payment gateway provider should checkout support?",
                    priority="Critical",
                    addresses="Missing payment gateway specification",
                )
            )
        elif re.search(r"\bupi\b", lower) and not re.search(r"\b(razorpay|paytm|phonepe|cashfree|stripe|gateway)\b", lower):
            decisions.append(
                PendingDecision(
                    id=f"dec-{len(decisions) + 1}",
                    decision="Select UPI payment gateway integration provider",
                    options_or_context="UPI payments require choosing a supported gateway/PSP and settlement account.",
                    owner="Client",
                )
            )
            questions.append(
                ClientQuestion(
                    id=f"q-{len(questions) + 1}",
                    question="Which payment aggregator/gateway will process UPI transactions, and are cards or COD also needed?",
                    priority="Critical",
                    addresses="Unconfirmed UPI payment provider",
                )
            )
        if not re.search(r"\b(shipping|delivery|fulfillment|courier|download|pickup)\b", lower):
            missing.append(
                MissingInformation(
                    id=f"mis-{len(missing) + 1}",
                    topic="Order fulfillment, shipping, or delivery rules",
                    why_needed="Order workflows depend on whether goods are physical (shipping/returns) or digital, plus tax rules.",
                    impact="Important",
                )
            )
            questions.append(
                ClientQuestion(
                    id=f"q-{len(questions) + 1}",
                    question="How will order fulfillment, shipping/delivery (if physical), taxes, and returns be handled?",
                    priority="Important",
                    addresses="Missing fulfillment and delivery process",
                )
            )
        if not re.search(r"\b(admin|inventory|backoffice|manage orders)\b", lower):
            missing.append(
                MissingInformation(
                    id=f"mis-{len(missing) + 1}",
                    topic="Order & catalog administration requirements",
                    why_needed="Clarifies how products, pricing, inventory, and orders are updated after launch.",
                    impact="Important",
                )
            )

    if is_health:
        if not re.search(r"\b(hipaa|gdpr|compliance|privacy|encryption|audit)\b", lower):
            missing.append(
                MissingInformation(
                    id=f"mis-{len(missing) + 1}",
                    topic="Healthcare data privacy and regulatory compliance",
                    why_needed="Hospital, doctor, and patient records require explicit regulatory, access, and audit controls.",
                    impact="Critical",
                )
            )
            questions.append(
                ClientQuestion(
                    id=f"q-{len(questions) + 1}",
                    question="Which healthcare data privacy/compliance standards and audit logging rules apply in your region?",
                    priority="Critical",
                    addresses="Missing regulatory compliance requirements",
                )
            )
        if not re.search(r"\b(appointment|billing|prescription|ehr|emr|lab|schedule)\b", lower):
            missing.append(
                MissingInformation(
                    id=f"mis-{len(missing) + 1}",
                    topic="Core clinical and administrative modules",
                    why_needed="Doctor and patient dashboards were requested without listing exact workflows (appointments, records, billing, prescriptions).",
                    impact="Critical",
                )
            )
            questions.append(
                ClientQuestion(
                    id=f"q-{len(questions) + 1}",
                    question="Which exact workflows belong in the doctor and patient dashboards (e.g., appointments, prescriptions, billing, reports)?",
                    priority="Critical",
                    addresses="Missing dashboard module definitions",
                )
            )

    if is_edu:
        if not re.search(r"\b(auth|login|sso|password|role|permission|teacher|admin)\b", lower):
            missing.append(
                MissingInformation(
                    id=f"mis-{len(missing) + 1}",
                    topic="User roles, authentication, and access permissions",
                    why_needed="Clarifies who marks attendance, who views records, and how accounts are provisioned.",
                    impact="Critical",
                )
            )
            questions.append(
                ClientQuestion(
                    id=f"q-{len(questions) + 1}",
                    question="Which user roles (e.g., teachers, students, admins) need access, and how should users log in?",
                    priority="Critical",
                    addresses="Missing user roles and authentication scope",
                )
            )
        if not re.search(r"\b(report|export|csv|pdf|notification|alert|schedule)\b", lower):
            missing.append(
                MissingInformation(
                    id=f"mis-{len(missing) + 1}",
                    topic="Attendance rules, reporting, and data export needs",
                    why_needed="Attendance workflows vary by class/session granularity, absence tracking, and report formats.",
                    impact="Important",
                )
            )
            questions.append(
                ClientQuestion(
                    id=f"q-{len(questions) + 1}",
                    question="Will attendance be tracked per class/day, and what reports or exports are needed?",
                    priority="Important",
                    addresses="Missing attendance tracking and reporting scope",
                )
            )

    # General cross-project gaps (only added when missing from request)
    if not is_ecom and not is_health and not re.search(r"\b(page|pages|screen|screens|module|modules|dashboard|section)\b", lower):
        missing.append(
            MissingInformation(
                id=f"mis-{len(missing) + 1}",
                topic="Required pages, screens, or core features",
                why_needed="Scope cannot be sized without knowing what sections or functionality the user needs.",
                impact="Critical",
            )
        )
        questions.append(
            ClientQuestion(
                id=f"q-{len(questions) + 1}",
                question="What is the primary purpose of the project, and which pages or features must be included?",
                priority="Critical",
                addresses="Missing pages and feature requirements",
            )
        )

    if not re.search(r"\b(target audience|customers?|patients?|students?|teachers?|users?|visitors?)\b", lower):
        missing.append(
            MissingInformation(
                id=f"mis-{len(missing) + 1}",
                topic="Target audience and primary users",
                why_needed="User journeys, accessibility, and content depend on who will use the system.",
                impact="Important",
            )
        )

    if not tl_match:
        missing.append(
            MissingInformation(
                id=f"mis-{len(missing) + 1}",
                topic="Delivery deadline and target milestones",
                why_needed="No concrete launch date or timeframe was specified.",
                impact="Critical",
            )
        )
        questions.append(
            ClientQuestion(
                id=f"q-{len(questions) + 1}",
                question="What is your expected delivery date or target timeline?",
                priority="Critical",
                addresses="Missing delivery deadline",
            )
        )

    if not re.search(r"\b(budget|cost|price|\$|₹|usd|inr)\b", lower):
        missing.append(
            MissingInformation(
                id=f"mis-{len(missing) + 1}",
                topic="Budget range",
                why_needed="Architectural choices and third-party services depend on budget constraints.",
                impact="Important",
            )
        )

    if not re.search(r"\b(content|copy|photo|image|asset|brand)\b", lower):
        missing.append(
            MissingInformation(
                id=f"mis-{len(missing) + 1}",
                topic="Content ownership and brand assets",
                why_needed="Copy, logos, and media assets require an assigned provider and schedule.",
                impact="Important",
            )
        )
        questions.append(
            ClientQuestion(
                id=f"q-{len(questions) + 1}",
                question="Who will provide the final text, branding, and media assets?",
                priority="Important",
                addresses="Missing content owner",
            )
        )

    if not re.search(r"\b(accept|criteria|kpi|metric|success|evaluate|testing)\b", lower):
        missing.append(
            MissingInformation(
                id=f"mis-{len(missing) + 1}",
                topic="Acceptance criteria and deployment environment",
                why_needed="Clear sign-off conditions and hosting ownership prevent delays at handover.",
                impact="Optional",
            )
        )

    for u in unclear[:3]:
        questions.append(
            ClientQuestion(
                id=f"q-{len(questions) + 1}",
                question=f"What measurable criteria define '{u.phrase}' for this project?",
                priority="Important",
                addresses=f"Unclear phrase: '{u.phrase}'",
            )
        )

    if not mentioned_tech:
        decisions.append(
            PendingDecision(
                id=f"dec-{len(decisions) + 1}",
                decision="Confirm technology stack and hosting environment",
                options_or_context="No implementation stack or deployment target was stated by the client.",
                owner="Client & Delivery Team",
            )
        )
    else:
        decisions.append(
            PendingDecision(
                id=f"dec-{len(decisions) + 1}",
                decision=f"Confirm deployment target and architectural fit for {', '.join(mentioned_tech)}",
                options_or_context="Client named initial technologies; hosting, scaling, and interface details remain open.",
                owner="Client & Delivery Team",
            )
        )

    decisions.append(
        PendingDecision(
            id=f"dec-{len(decisions) + 1}",
            decision="Approve v1 feature priorities and sign-off criteria",
            options_or_context="Confirm essential release scope before implementation begins.",
            owner="Client",
        )
    )

    deliverables = [
        DeliverableItem(
            id="del-1",
            title="Finalize scope, user roles, and feature list",
            description="Resolve open questions and confirm v1 modules before build.",
        ),
        DeliverableItem(
            id="del-2",
            title="Approve visual layout and content ownership",
            description="Confirm UI direction, brand assets, and copy readiness.",
        ),
        DeliverableItem(
            id="del-3",
            title="Implement core frontend and backend workflows",
            description="Deliver validated functionality once pending technical decisions are approved.",
        ),
        DeliverableItem(
            id="del-4",
            title="Test against acceptance criteria and deploy",
            description="Verify functionality across target devices and publish to agreed host.",
        ),
    ]

    risks = [
        ProjectRisk(
            id="risk-1",
            risk="Scope ambiguity before build starts",
            reason="Unspecified modules, roles, or subjective descriptors can cause rework.",
            mitigation="Confirm Critical clarification questions and lock v1 scope upfront.",
            severity="High",
        ),
        ProjectRisk(
            id="risk-2",
            risk="Schedule slippage from unconfirmed dependencies",
            reason="Missing third-party credentials, content assets, or approval owners delay release.",
            mitigation="Assign decision owners and delivery milestones before coding.",
            severity="Medium",
        ),
    ]

    tech_brief_val = (
        f"Client specified: {', '.join(mentioned_tech)}. Hosting and remaining constraints not specified."
        if mentioned_tech
        else "Not specified"
    )

    brief = ProjectBrief(
        project_title=f"{project_type} (Draft Review)",
        project_overview=f"Client requested a {project_type.lower()}. Unconfirmed scope items remain marked pending clarification.",
        project_objective="Not specified",
        target_audience="Not specified"
        if not re.search(r"\b(customers?|patients?|doctors?|students?|teachers?|users?)\b", lower)
        else "Stated user group(s) from the request; detailed user roles and volume not specified.",
        confirmed_requirements="\n".join(f"- {c.requirement}" for c in confirmed) or "Not specified",
        required_pages_or_modules="Not specified",
        feature_requirements="\n".join(f"- {c.requirement}" for c in confirmed)
        if len(confirmed) > 1
        else "Not specified",
        technical_requirements=tech_brief_val,
        deliverables="\n".join(f"- {d.title}" for d in deliverables),
        timeline=timeline_str,
        constraints_and_dependencies="Not specified",
        acceptance_criteria="Not specified",
        pending_decisions="\n".join(f"- {d.decision}" for d in decisions),
        unresolved_fields=[],
    )

    extraction = GeminiExtractionOutput(
        project_type=project_type,
        confirmed_requirements=confirmed,
        unclear_statements=unclear,
        missing_information=missing,
        pending_decisions=decisions,
        project_brief=brief,
        deliverables=deliverables,
        client_questions=questions,
        project_risks=risks,
    )

    return validate_and_build_result(
        extraction,
        original_request,
        engine="fallback",
        model="offline-fallback",
        web_research_used=False,
        web_research_available=web_research_available,
        fallback_reason=fallback_reason,
    )


_REPLY_TOPIC_HINTS: list[tuple[re.Pattern[str], re.Pattern[str]]] = [
    (
        re.compile(r"\b(timeline|deadline|launch|date|schedule|quick|quickly|fast)\b", re.I),
        re.compile(r"\b(\d+\s*(?:days?|weeks?|months?|years?)|(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)|q[1-4]|launch|soon|asap|later|tbd)\b", re.I),
    ),
    (
        re.compile(r"\b(budget|cost|pricing|price)\b", re.I),
        re.compile(r"(?:\$\s*\d|₹\s*\d|€\s*\d|\b\d[\d,]*\s*(?:usd|inr|eur|dollars|rupees|budget)|tbd|depends|flexible|not sure)\b", re.I),
    ),
    (
        re.compile(r"\b(page|pages|screen|screens|module|modules|navigation|scope)\b", re.I),
        re.compile(r"\b(home|about|contact|pricing|catalog|cart|checkout|dashboard|login|faq|pages?|modules?|portal|admin|reports?)\b", re.I),
    ),
    (
        re.compile(r"\b(audience|users|customer|students|doctors|patients|persona)\b", re.I),
        re.compile(r"\b(users?|customers?|b2b|b2c|shoppers?|students?|teachers?|doctors?|patients?|retail|clinics?|admin)\b", re.I),
    ),
    (
        re.compile(r"\b(payment|gateway|upi|stripe|paypal|razorpay|checkout)\b", re.I),
        re.compile(r"\b(upi|stripe|paypal|razorpay|card|cash|payment|cod)\b", re.I),
    ),
    (
        re.compile(r"\b(tech|stack|host|hosting|database|platform|framework|modern|attractive|easy|design)\b", re.I),
        re.compile(r"\b(react|python|sqlite|postgres|mysql|flask|django|aws|vercel|render|wordpress|shopify|wcag|tailwind|modern|nice|clean|minimal|dark|light|simple|reference|example)\b", re.I),
    ),
]


def run_fallback_reply_evaluation(
    req: ApplyReplyRequest,
) -> tuple[list[tuple[str, ItemStatus, str, str]], str]:
    """Deterministic fallback reply evaluator extracting verbatim reply quotes per open item."""
    clauses = [
        c.strip()
        for c in re.split(r"(?<=[.!?])\s+|\n+|;\s*", req.client_reply)
        if len(c.strip()) >= 2
    ]
    if not clauses and req.client_reply.strip():
        clauses = [req.client_reply.strip()]

    open_items: list[tuple[str, str, ItemStatus]] = []
    for u in req.unclear_statements:
        uid = str(u.get("id", "")).strip()
        text = f"{u.get('phrase', '')} {u.get('clarification_required', '')}".strip()
        if uid:
            open_items.append((uid, text, "unclear"))
    for m in req.missing_information:
        mid = str(m.get("id", "")).strip()
        text = f"{m.get('topic', '')} {m.get('why_needed', '')}".strip()
        if mid:
            open_items.append((mid, text, "missing"))
    for d in req.pending_decisions:
        did = str(d.get("id", "")).strip()
        text = f"{d.get('decision', '')} {d.get('options_or_context', '')}".strip()
        if did:
            open_items.append((did, text, "assumed"))

    proposals: list[tuple[str, ItemStatus, str, str]] = []
    for item_id, item_text, current_status in open_items:
        item_tokens = _meaningful_tokens(item_text)
        best_clause = ""
        best_score = 0

        for clause in clauses:
            score = 0
            c_tokens = _meaningful_tokens(clause)
            score += len(item_tokens & c_tokens) * 3
            for item_re, reply_re in _REPLY_TOPIC_HINTS:
                if item_re.search(item_text) and reply_re.search(clause):
                    score += 2
            if score > best_score:
                best_score = score
                best_clause = clause

        if best_score < 2 or not best_clause:
            proposals.append(
                (item_id, current_status, "", "No matching clarification found in client reply.")
            )
            continue

        if is_vague_reply_answer(best_clause):
            proposals.append(
                (
                    item_id,
                    "unclear",
                    best_clause,
                    "Matched reply segment remains vague or non-committal without concrete metrics.",
                )
            )
        else:
            proposals.append(
                (
                    item_id,
                    "confirmed",
                    best_clause,
                    "Concrete clarification extracted from client reply (offline fallback engine).",
                )
            )

    return proposals, "Evaluated client reply using rule-based deterministic fallback engine."
