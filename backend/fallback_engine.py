"""Deterministic rule-based fallback analyzer for BriefReady.

Runs when the Gemini API key is absent/invalid, quota is exhausted, or network
connectivity fails. Produces a transparent, evidence-grounded analysis clearly
marked as coming from the deterministic fallback engine rather than Gemini AI.
"""

from __future__ import annotations

import re

from backend.schemas import (
    AnalysisResult,
    ClientQuestion,
    ConfirmedRequirement,
    DeliverableItem,
    GeminiExtractionOutput,
    MissingInformation,
    PendingDecision,
    ProjectBrief,
    ProjectRisk,
    UnclearStatement,
)
from backend.validator import validate_and_build_result

_AMBIGUOUS_PATTERNS: list[tuple[str, str, str]] = [
    (
        r"\bmodern\b",
        "Visual style, typography, color direction, and layout expectations vary widely by industry.",
        "Ask the client for 2–3 reference websites or visual style preferences.",
    ),
    (
        r"\bquick(?:ly)?\b|\bfast\b|\basap\b|\bsoon\b",
        "No concrete target launch date, sprint duration, or milestone schedule is defined.",
        "Confirm an exact delivery deadline and any phased launch dates.",
    ),
    (
        r"\battractive\b|\bbeautiful\b|\bgood[- ]looking\b|\bclean\b|\bsleek\b|\bprofessional\b",
        "Aesthetic quality is subjective and cannot be verified without agreed brand or design criteria.",
        "Define brand guidelines, color/font constraints, and design review sign-off criteria.",
    ),
    (
        r"\beasy to use\b|\buser[- ]friendly\b|\bintuitive\b|\bsimple\b",
        "Usability depends on target user personas, device types, and accessibility expectations.",
        "Identify target users, primary workflows, and required accessibility/device support.",
    ),
    (
        r"\bscalable\b|\brobust\b|\bsecure\b|\bhigh[- ]performance\b",
        "Non-functional expectations lack measurable traffic, latency, or compliance targets.",
        "Specify expected concurrent users, uptime/performance targets, and security standards.",
    ),
]

_DOMAIN_RULES: list[tuple[str, str]] = [
    (r"\be-?commerce\b|\bcart\b|\bpurchase\b|\bcheckout\b|\bproducts?\b|\bstore\b", "E-Commerce Web Application"),
    (r"\battendance\b|\bstudent\b|\bteacher\b|\bcourse\b|\blearning\b|\beducation\b", "Educational Platform"),
    (r"\bpatient\b|\bclinic\b|\bdoctor\b|\bhealthcare\b|\bmedical\b", "Healthcare Application"),
    (r"\bmobile app\b|\bandroid\b|\bios\b", "Mobile Application"),
    (r"\bml\b|\bmachine learning\b|\bai\b|\bmodel\b|\bprediction\b", "AI / Machine Learning System"),
    (r"\bwebsite\b|\blanding page\b|\bweb page\b", "Website Development"),
    (r"\bplatform\b|\bdashboard\b|\bportal\b|\bweb app\b|\bsystem\b", "Web Application"),
]

_TIMELINE_EXTRACT_RE = re.compile(
    r"(?:within|in|by)\s+(?:\d+|one|two|three|four|five|six|seven|eight|nine|ten|twelve)\s+(?:days?|weeks?|months?|years?|hours?)"
    r"|\b(?:january|february|march|april|may|june|july|august|september|october|november|december)\s+\d{1,2}(?:,\s*\d{4})?\b",
    re.IGNORECASE,
)


def _detect_project_type(text: str) -> str:
    for pattern, label in _DOMAIN_RULES:
        if re.search(pattern, text, re.IGNORECASE):
            return label
    return "Software Project"


def _extract_sentences(text: str) -> list[str]:
    parts = [p.strip() for p in re.split(r"(?<=[.!?])\s+|\n+", text) if p.strip()]
    return parts


def run_fallback_analysis(
    original_request: str,
    *,
    fallback_reason: str = "Fallback mode active",
    web_research_available: bool = False,
) -> AnalysisResult:
    """Analyze client_request deterministically without inventing unsupported scope."""
    lower = original_request.lower()
    project_type = _detect_project_type(original_request)
    sentences = _extract_sentences(original_request)

    confirmed: list[ConfirmedRequirement] = []
    unclear: list[UnclearStatement] = []
    missing: list[MissingInformation] = []
    decisions: list[PendingDecision] = []
    questions: list[ClientQuestion] = []
    risks: list[ProjectRisk] = []
    deliverables: list[DeliverableItem] = []

    # 1. Extract concrete confirmed statements grounded in verbatim substrings.
    # Project type anchor
    type_match = re.search(
        r"\b(?:e-?commerce\s+website(?:\s+for\s+[a-z0-9\s-]+)?|website|web\s*app(?:lication)?|mobile\s+app(?:lication)?|student\s+attendance\s+platform|platform|system|portal|dashboard)\b",
        original_request,
        re.IGNORECASE,
    )
    if type_match:
        confirmed.append(
            ConfirmedRequirement(
                id="req-1",
                requirement=f"Build a {type_match.group(0).strip().lower()}.",
                evidence_quote=type_match.group(0).strip(),
                explanation="Core deliverable type explicitly stated by the client.",
            )
        )

    # Role / capability extraction from clauses like "X can Y" / "users should Y" / "for clothing"
    for match in re.finditer(
        r"\b(users?|customers?|visitors?|teachers?|students?|admins?|administrators?|doctors?|patients?)\s+(?:can|should|must|will|need\s+to)\s+([^.!?\n]+)",
        original_request,
        re.IGNORECASE,
    ):
        quote = match.group(0).strip()
        confirmed.append(
            ConfirmedRequirement(
                id=f"req-{len(confirmed) + 1}",
                requirement=quote[0].upper() + quote[1:].rstrip(".") + ".",
                evidence_quote=quote,
                explanation=f"Explicit user role capability stated for {match.group(1).lower()}.",
            )
        )

    # Concrete timeline extraction
    tl_match = _TIMELINE_EXTRACT_RE.search(original_request)
    timeline_str = "Not specified"
    if tl_match:
        tl_quote = tl_match.group(0).strip()
        timeline_str = f"{tl_quote} (verbatim client target)"
        confirmed.append(
            ConfirmedRequirement(
                id=f"req-{len(confirmed) + 1}",
                requirement=f"Deliver {tl_quote}.",
                evidence_quote=tl_quote,
                explanation="Explicit delivery timeframe specified by the client.",
            )
        )

    if not confirmed and sentences:
        # Preserve only the factual noun phrase if present without subjective claims.
        first_sentence = sentences[0]
        confirmed.append(
            ConfirmedRequirement(
                id="req-1",
                requirement=f"Scope anchored to stated request: {project_type}.",
                evidence_quote=first_sentence,
                explanation="High-level request text provided; detailed functional requirements remain unconfirmed.",
            )
        )

    # 2. Detect ambiguous words/phrases.
    for pattern, why, clar in _AMBIGUOUS_PATTERNS:
        m = re.search(pattern, original_request, re.IGNORECASE)
        if m:
            phrase = m.group(0)
            unclear.append(
                UnclearStatement(
                    id=f"unc-{len(unclear) + 1}",
                    phrase=phrase,
                    why_ambiguous=why,
                    clarification_required=clar,
                )
            )

    # 3. Identify domain-relevant missing information & pending decisions.
    is_ecom = "e-commerce" in project_type.lower() or "cart" in lower or "purchase" in lower
    is_edu = "educational" in project_type.lower() or "attendance" in lower

    if is_ecom:
        if not re.search(r"\b(stripe|paypal|razorpay|payment|upi|card)\b", lower):
            missing.append(
                MissingInformation(
                    id=f"mis-{len(missing) + 1}",
                    topic="Payment gateway & supported payment methods",
                    why_needed="Checkout cannot be built or tested without selecting a payment processor and currency.",
                    impact="Critical",
                )
            )
            decisions.append(
                PendingDecision(
                    id=f"dec-{len(decisions) + 1}",
                    decision="Select payment provider and checkout compliance flow",
                    options_or_context="Options depend on region, transaction fees, and supported payment methods.",
                    owner="Client",
                )
            )
            questions.append(
                ClientQuestion(
                    id=f"q-{len(questions) + 1}",
                    question="Which payment provider(s) and payment methods (cards, UPI, wallets) must checkout support?",
                    priority="Critical",
                    addresses="Missing payment gateway specification",
                )
            )
        if not re.search(r"\b(shipping|delivery|fulfillment|courier|tracking)\b", lower):
            missing.append(
                MissingInformation(
                    id=f"mis-{len(missing) + 1}",
                    topic="Shipping, delivery workflow & order fulfillment",
                    why_needed="Clothing orders require shipping zones, tax rules, returns policy, and order status updates.",
                    impact="Critical",
                )
            )
            questions.append(
                ClientQuestion(
                    id=f"q-{len(questions) + 1}",
                    question="How will shipping rates, delivery tracking, and returns be handled after an order is placed?",
                    priority="Critical",
                    addresses="Missing delivery and fulfillment process",
                )
            )
        if not re.search(r"\b(admin|inventory|catalog|size|variant)\b", lower):
            missing.append(
                MissingInformation(
                    id=f"mis-{len(missing) + 1}",
                    topic="Product catalog management & inventory admin",
                    why_needed="Clothing items typically require size/color variants, stock counts, and an admin view to update products.",
                    impact="Important",
                )
            )
            questions.append(
                ClientQuestion(
                    id=f"q-{len(questions) + 1}",
                    question="Do you need an admin panel to manage clothing sizes, stock inventory, and orders?",
                    priority="Important",
                    addresses="Missing administrative and catalog requirements",
                )
            )
    else:
        if not re.search(r"\b(page|pages|screen|screens|module|modules|section)\b", lower):
            missing.append(
                MissingInformation(
                    id=f"mis-{len(missing) + 1}",
                    topic="Required pages or functional modules",
                    why_needed="Scope cannot be estimated without knowing which views or workflows are included.",
                    impact="Critical",
                )
            )
            questions.append(
                ClientQuestion(
                    id=f"q-{len(questions) + 1}",
                    question="Which specific pages or core modules should be included in the initial release?",
                    priority="Critical",
                    addresses="Missing required pages/modules",
                )
            )

    if is_edu and not re.search(r"\b(auth|login|sso|password|role|permission)\b", lower):
        missing.append(
            MissingInformation(
                id=f"mis-{len(missing) + 1}",
                topic="Authentication, role permissions & institutional data privacy",
                why_needed="Teachers, students, and administrators require separate permissions and protected student records.",
                impact="Critical",
            )
        )
        questions.append(
            ClientQuestion(
                id=f"q-{len(questions) + 1}",
                question="How should teachers, students, and administrators log in, and who manages user accounts?",
                priority="Critical",
                addresses="Missing authentication and access control details",
            )
        )

    if not tl_match:
        missing.append(
            MissingInformation(
                id=f"mis-{len(missing) + 1}",
                topic="Delivery deadline & milestone dates",
                why_needed="No concrete launch date or delivery window was provided.",
                impact="Critical",
            )
        )
        questions.append(
            ClientQuestion(
                id=f"q-{len(questions) + 1}",
                question="What is your target launch date or expected delivery timeline?",
                priority="Critical",
                addresses="Missing deadline" + (" / unclear 'quickly'" if re.search(r"quick|fast", lower) else ""),
            )
        )

    if not re.search(r"\b(budget|cost|price|\$|₹|usd|inr)\b", lower):
        missing.append(
            MissingInformation(
                id=f"mis-{len(missing) + 1}",
                topic="Budget range",
                why_needed="Architecture, third-party services, and scope trade-offs depend on available budget.",
                impact="Important",
            )
        )

    if not re.search(r"\b(content|copy|photo|image|asset|brand)\b", lower):
        missing.append(
            MissingInformation(
                id=f"mis-{len(missing) + 1}",
                topic="Content ownership & brand assets",
                why_needed="Delivery stalls when text copy, product photos, or brand guidelines have no assigned owner.",
                impact="Important",
            )
        )
        questions.append(
            ClientQuestion(
                id=f"q-{len(questions) + 1}",
                question="Who will provide the final text copy, images, and brand assets, and when will they be ready?",
                priority="Important",
                addresses="Missing content owner",
            )
        )

    if not re.search(r"\b(accept|criteria|kpi|metric|success|evaluate)\b", lower):
        missing.append(
            MissingInformation(
                id=f"mis-{len(missing) + 1}",
                topic="Acceptance criteria",
                why_needed="Clear sign-off conditions prevent subjective disagreements at handover.",
                impact="Important",
            )
        )
        questions.append(
            ClientQuestion(
                id=f"q-{len(questions) + 1}",
                question="How will you evaluate and sign off on the completed work before launch?",
                priority="Optional",
                addresses="Missing acceptance criteria",
            )
        )

    # Convert unclear statements into direct questions
    for u in unclear[:3]:
        questions.append(
            ClientQuestion(
                id=f"q-{len(questions) + 1}",
                question=f"What does '{u.phrase}' mean specifically for this project (examples, targets, or constraints)?",
                priority="Important",
                addresses=f"Unclear phrase: '{u.phrase}'",
            )
        )

    # Decisions pending
    decisions.extend(
        [
            PendingDecision(
                id=f"dec-{len(decisions) + 1}",
                decision="Approve technology stack and hosting environment",
                options_or_context="No technical platform or hosting provider has been confirmed yet.",
                owner="Client & Delivery Team",
            ),
            PendingDecision(
                id=f"dec-{len(decisions) + 1}",
                decision="Approve visual direction and feature scope priority",
                options_or_context="Confirm must-have v1 features versus later-phase enhancements.",
                owner="Client",
            ),
        ]
    )

    # Tailored deliverables
    deliverables = [
        DeliverableItem(
            id="del-1",
            title="Confirm scope, modules, and user roles",
            description="Sign off on final pages/workflows before build starts.",
        ),
        DeliverableItem(
            id="del-2",
            title="Approve visual direction and content plan",
            description="Agree on layout style, brand assets, and content ownership.",
        ),
        DeliverableItem(
            id="del-3",
            title="Implement core frontend and backend workflows",
            description="Build verified features once pending technical decisions are approved.",
        ),
        DeliverableItem(
            id="del-4",
            title="Test functionality and complete deployment",
            description="Verify against agreed acceptance criteria and deploy to target environment.",
        ),
    ]

    # Risks
    risks = [
        ProjectRisk(
            id="risk-1",
            risk="Scope creep from undefined features and subjective criteria",
            reason="Ambiguous terms or missing module lists leave room for mismatched expectations.",
            mitigation="Resolve Critical clarification questions and lock v1 scope before coding.",
            severity="High",
        ),
        ProjectRisk(
            id="risk-2",
            risk="Delivery delays due to missing content or unconfirmed integrations",
            reason="Waiting on assets, third-party accounts, or approval decisions late in build blocks launch.",
            mitigation="Assign content and approval owners upfront with target dates.",
            severity="Medium",
        ),
    ]

    brief = ProjectBrief(
        project_title=f"{project_type} (Draft Review)",
        project_overview=f"Client requested a {project_type.lower()} based on the submitted request. Unspecified details remain marked pending client confirmation.",
        project_objective="Not specified"
        if not re.search(r"\b(goal|objective|increase|sell|manage|track|allow|enable)\b", lower)
        else "Deliver the core capabilities stated in the client request once open questions are resolved.",
        target_audience="Not specified"
        if not re.search(r"\b(students?|teachers?|customers?|shoppers?|patients?|users?|admins?)\b", lower)
        else "Stated user group(s) referenced in the original request; full persona details not specified.",
        confirmed_requirements="\n".join(f"- {c.requirement}" for c in confirmed) or "Not specified",
        required_pages_or_modules="Not specified",
        feature_requirements="\n".join(f"- {c.requirement}" for c in confirmed)
        if len(confirmed) > 1
        else "Not specified",
        technical_requirements="Not specified",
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
        model="deterministic-fallback",
        web_research_used=False,
        web_research_available=web_research_available,
        fallback_reason=fallback_reason,
    )
