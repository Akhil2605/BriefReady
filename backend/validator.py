"""Rule-based Python validation engine for BriefReady.

Ensures every confirmed requirement is backed by verifiable verbatim evidence
from the original client request, removes duplicates, rejects fabricated
assumptions (budgets, timelines, tech stacks), and keeps AI suggestions clearly
separated from client-confirmed facts.
"""

from __future__ import annotations

import re
from datetime import datetime, timezone

from backend.schemas import (
    BRIEF_SECTION_KEYS,
    AnalysisMetadata,
    AnalysisResult,
    ClientQuestion,
    ConfirmedRequirement,
    DeliverableItem,
    EvidenceItem,
    ExternalReference,
    GeminiExtractionOutput,
    MissingInformation,
    PendingDecision,
    ProjectBrief,
    ProjectRisk,
    SlimGeminiExtractionOutput,
    UnclearStatement,
    hydrate_slim_extraction,
)

# Concrete timeline indicators (subjective words like "quickly" or "fast" are NOT concrete).
_CONCRETE_TIMELINE_RE = re.compile(
    r"\b(?:"
    r"(?:\d+|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\s*"
    r"(?:day|days|week|weeks|month|months|year|years|hour|hours)"
    r"|(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|"
    r"aug(?:ust)?|sep(?:tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\s+\d{1,2}"
    r"|q[1-4]\s*20\d{2}"
    r"|20\d{2}-\d{2}-\d{2}"
    r"|by\s+(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday|end\s+of)"
    r")\b",
    re.IGNORECASE,
)

# Specific technology/vendor/payment tokens that must never be assumed as confirmed facts.
_SPEC_TECH_OR_VENDOR_TERMS = {
    "react",
    "next.js",
    "nextjs",
    "angular",
    "vue",
    "svelte",
    "tailwind",
    "flask",
    "django",
    "fastapi",
    "node.js",
    "nodejs",
    "express",
    "python",
    "typescript",
    "postgresql",
    "postgres",
    "mysql",
    "mongodb",
    "sqlite",
    "redis",
    "aws",
    "gcp",
    "azure",
    "render",
    "vercel",
    "netlify",
    "stripe",
    "paypal",
    "razorpay",
    "shopify",
    "wordpress",
    "woocommerce",
    "firebase",
    "supabase",
    "docker",
    "kubernetes",
    "upi",
}

_INDUSTRY_VERTICAL_TERMS = {
    "clothing",
    "apparel",
    "fashion",
    "garment",
    "garments",
    "footwear",
    "shoes",
    "grocery",
    "groceries",
    "restaurant",
    "hospital",
    "clinic",
    "patient",
    "patients",
    "doctor",
    "doctors",
    "medical",
    "healthcare",
    "student",
    "students",
    "teacher",
    "teachers",
    "attendance",
    "real estate",
}

_BUDGET_RE = re.compile(
    r"(?:\$\s*\d|₹\s*\d|€\s*\d|£\s*\d|\b\d[\d,]*\s*(?:usd|inr|eur|gbp|dollars|rupees)\b|\bbudget\b)",
    re.IGNORECASE,
)

_VAGUE_ONLY_WORDS = {
    "modern",
    "attractive",
    "nice",
    "good",
    "great",
    "clean",
    "sleek",
    "professional",
    "fast",
    "quickly",
    "quick",
    "easy",
    "easy to use",
    "user-friendly",
    "user friendly",
    "intuitive",
    "scalable",
    "robust",
    "seamless",
    "high quality",
    "high-quality",
    "responsive",
    "best",
}


def _normalize_whitespace(text: str) -> str:
    return re.sub(r"\s+", " ", text).strip()


def _tokenize(text: str) -> set[str]:
    return set(re.findall(r"[a-z0-9]+", text.lower()))


def find_evidence_span(original_request: str, quote: str) -> tuple[str, int, int] | None:
    """Locate a verbatim or whitespace-normalized quote inside original_request.

    Returns (matched_text, start_index, end_index) or None if not found.
    """
    cleaned = quote.strip().strip("\"'`“”‘’")
    if len(cleaned) < 2:
        return None

    # 1. Exact match
    idx = original_request.find(cleaned)
    if idx != -1:
        return original_request[idx : idx + len(cleaned)], idx, idx + len(cleaned)

    # 2. Case-insensitive match
    lower_req = original_request.lower()
    lower_q = cleaned.lower()
    idx = lower_req.find(lower_q)
    if idx != -1:
        return original_request[idx : idx + len(cleaned)], idx, idx + len(cleaned)

    # 3. Whitespace/punctuation tolerant regex match on original_request
    words = [re.escape(w) for w in re.findall(r"[A-Za-z0-9'-]+", cleaned)]
    if words:
        pattern = r"[\s,.;:!?\"'()-]*".join(words)
        m = re.search(pattern, original_request, re.IGNORECASE)
        if m:
            return original_request[m.start() : m.end()], m.start(), m.end()

    return None


def _is_too_similar(a: str, b: str, threshold: float = 0.78) -> bool:
    na = _normalize_whitespace(a).lower()
    nb = _normalize_whitespace(b).lower()
    if not na or not nb:
        return False
    if na == nb:
        return True
    ta = _tokenize(na)
    tb = _tokenize(nb)
    if not ta or not tb:
        return False
    intersection = len(ta & tb)
    union = len(ta | tb)
    return (intersection / union) >= threshold


def _has_ungrounded_assumption(requirement_text: str, original_request: str) -> str | None:
    """Detect if a supposedly confirmed claim injects unstated tech, industry, budget, or deadline."""
    req_lower = requirement_text.lower()
    orig_lower = original_request.lower()

    for term in _SPEC_TECH_OR_VENDOR_TERMS:
        if re.search(rf"\b{re.escape(term)}\b", req_lower) and not re.search(
            rf"\b{re.escape(term)}\b", orig_lower
        ):
            return f"Mentions unstated technology/service '{term}'."

    for term in _INDUSTRY_VERTICAL_TERMS:
        if re.search(rf"\b{re.escape(term)}\b", req_lower) and not re.search(
            rf"\b{re.escape(term)}\b", orig_lower
        ):
            return f"Assumes unstated industry or domain detail '{term}'."

    if _BUDGET_RE.search(requirement_text) and not _BUDGET_RE.search(original_request):
        return "Mentions budget or pricing not present in original request."

    if _CONCRETE_TIMELINE_RE.search(requirement_text) and not _CONCRETE_TIMELINE_RE.search(
        original_request
    ):
        return "Mentions concrete timeline not present in original request."

    return None


def _is_purely_subjective_claim(requirement_text: str, evidence_quote: str) -> bool:
    """Return True if the item treats an ambiguous adjective alone as a concrete requirement."""
    q_norm = re.sub(r"[^a-z0-9\s-]", "", evidence_quote.lower()).strip()
    if q_norm in _VAGUE_ONLY_WORDS:
        return True
    tokens = _tokenize(requirement_text)
    if tokens and tokens.issubset({t for w in _VAGUE_ONLY_WORDS for t in _tokenize(w)} | {"must", "be", "should", "look", "need", "needs", "to", "a", "an", "the", "and"}):
        return True
    return False


def _deduplicate_confirmed(
    items: list[ConfirmedRequirement],
) -> tuple[list[ConfirmedRequirement], int]:
    kept: list[ConfirmedRequirement] = []
    removed = 0
    for item in items:
        if any(_is_too_similar(item.requirement, prev.requirement) for prev in kept):
            removed += 1
            continue
        kept.append(item)
    return kept, removed


def _deduplicate_unclear(items: list[UnclearStatement]) -> list[UnclearStatement]:
    kept: list[UnclearStatement] = []
    for item in items:
        if any(
            item.phrase.strip().lower() == prev.phrase.strip().lower()
            or _is_too_similar(item.phrase, prev.phrase, 0.9)
            for prev in kept
        ):
            continue
        kept.append(item)
    return kept


def _deduplicate_missing(items: list[MissingInformation]) -> list[MissingInformation]:
    kept: list[MissingInformation] = []
    for item in items:
        if any(_is_too_similar(item.topic, prev.topic, 0.72) for prev in kept):
            continue
        kept.append(item)
    return kept


def _deduplicate_decisions(items: list[PendingDecision]) -> list[PendingDecision]:
    kept: list[PendingDecision] = []
    for item in items:
        if any(_is_too_similar(item.decision, prev.decision, 0.72) for prev in kept):
            continue
        kept.append(item)
    return kept


def _deduplicate_deliverables(items: list[DeliverableItem]) -> list[DeliverableItem]:
    kept: list[DeliverableItem] = []
    for item in items:
        if any(_is_too_similar(item.title, prev.title, 0.75) for prev in kept):
            continue
        kept.append(item)
    return kept


def _deduplicate_questions(items: list[ClientQuestion]) -> list[ClientQuestion]:
    priority_rank = {"Critical": 0, "Important": 1, "Optional": 2}
    kept: list[ClientQuestion] = []
    for item in sorted(items, key=lambda q: priority_rank.get(q.priority, 1)):
        if any(_is_too_similar(item.question, prev.question, 0.72) for prev in kept):
            continue
        kept.append(item)
    return kept


def _deduplicate_risks(items: list[ProjectRisk]) -> list[ProjectRisk]:
    kept: list[ProjectRisk] = []
    for item in items:
        if any(_is_too_similar(item.risk, prev.risk, 0.72) for prev in kept):
            continue
        kept.append(item)
    return kept


def _sanitize_brief(
    brief: ProjectBrief,
    original_request: str,
    confirmed: list[ConfirmedRequirement],
    pending_decisions: list[PendingDecision],
    deliverables: list[DeliverableItem],
) -> tuple[ProjectBrief, list[str]]:
    """Ensure brief fields reflect validated evidence and never invent missing details."""
    notes: list[str] = []
    data = brief.model_dump()

    # Synchronize confirmed_requirements brief section strictly with verified items.
    if confirmed:
        data["confirmed_requirements"] = "\n".join(
            f"- {c.requirement} (Evidence: \"{c.evidence_quote}\")" for c in confirmed
        )
    else:
        data["confirmed_requirements"] = "Not specified"

    # Guard timeline against invented schedules when no concrete timeline exists in request.
    has_concrete_timeline = bool(_CONCRETE_TIMELINE_RE.search(original_request))
    timeline_val = str(data.get("timeline", "")).strip()
    if not has_concrete_timeline:
        if timeline_val and "not specified" not in timeline_val.lower():
            if _CONCRETE_TIMELINE_RE.search(timeline_val):
                notes.append(
                    "Replaced ungrounded concrete timeline in Project Brief with 'Not specified'."
                )
                data["timeline"] = "Not specified"
            elif re.search(r"\b(quick|quickly|fast|soon|asap)\b", original_request, re.IGNORECASE):
                data["timeline"] = (
                    "Not specified (client requested rapid delivery, but no target date or duration was provided)"
                )
            else:
                data["timeline"] = "Not specified"
        elif not timeline_val:
            data["timeline"] = "Not specified"

    # Guard technical_requirements against unstated frameworks/infrastructure.
    tech_val = str(data.get("technical_requirements", "")).strip()
    if tech_val and "not specified" not in tech_val.lower():
        orig_lower = original_request.lower()
        fabricated_terms = [
            term
            for term in _SPEC_TECH_OR_VENDOR_TERMS
            if re.search(rf"\b{re.escape(term)}\b", tech_val.lower())
            and not re.search(rf"\b{re.escape(term)}\b", orig_lower)
        ]
        if fabricated_terms:
            notes.append(
                f"Removed unstated technology assumptions from Technical Requirements ({', '.join(sorted(fabricated_terms))})."
            )
            data["technical_requirements"] = "Not specified (technical stack awaiting client decision)"

    # Ensure deliverables summary exists if deliverables were generated.
    if not str(data.get("deliverables", "")).strip():
        if deliverables:
            data["deliverables"] = "\n".join(f"- {d.title}" for d in deliverables)
        else:
            data["deliverables"] = "Not specified"

    # Ensure pending_decisions summary matches pending_decisions list if empty.
    if not str(data.get("pending_decisions", "")).strip():
        if pending_decisions:
            data["pending_decisions"] = "\n".join(f"- {d.decision}" for d in pending_decisions)
        else:
            data["pending_decisions"] = "Not specified"

    # Normalize blank fields to "Not specified"
    for key in BRIEF_SECTION_KEYS:
        val = str(data.get(key, "")).strip()
        data[key] = val if val else "Not specified"

    unresolved: list[str] = []
    for key in BRIEF_SECTION_KEYS:
        lower = data[key].lower()
        if (
            "not specified" in lower
            or "awaiting" in lower
            or "pending" in lower
            or "to be confirmed" in lower
            or "clarification needed" in lower
            or key == "pending_decisions"
            and data[key] != "None"
        ):
            unresolved.append(key)

    data["unresolved_fields"] = unresolved
    return ProjectBrief(**data), notes


def validate_partial_confirmed(
    items: list[ConfirmedRequirement],
    original_request: str,
) -> list[ConfirmedRequirement]:
    """Validate a streamed list of confirmed requirements against original_request."""
    verified: list[ConfirmedRequirement] = []
    for idx, req in enumerate(items, start=1):
        span = find_evidence_span(original_request, req.evidence_quote)
        if span is None:
            continue
        matched_quote, _, _ = span
        if _has_ungrounded_assumption(req.requirement, original_request):
            continue
        if _is_purely_subjective_claim(req.requirement, matched_quote):
            continue
        verified.append(
            ConfirmedRequirement(
                id=req.id or f"req-{idx}",
                requirement=_normalize_whitespace(req.requirement),
                evidence_quote=matched_quote,
                explanation=_normalize_whitespace(req.explanation)
                or "Explicitly stated in the client request.",
                source_label="Client Provided",
            )
        )
    deduped, _ = _deduplicate_confirmed(verified)
    return deduped


def validate_and_build_result(
    raw: GeminiExtractionOutput | SlimGeminiExtractionOutput,
    original_request: str,
    *,
    engine: str,
    model: str,
    web_research_used: bool = False,
    web_research_available: bool = True,
    external_references: list[ExternalReference] | None = None,
    fallback_reason: str = "",
) -> AnalysisResult:
    """Validate model output against original_request and return safe AnalysisResult."""
    if isinstance(raw, SlimGeminiExtractionOutput):
        raw = hydrate_slim_extraction(raw)
    validation_notes: list[str] = []

    validated_confirmed: list[ConfirmedRequirement] = []
    validated_unclear = list(raw.unclear_statements)
    validated_missing = list(raw.missing_information)
    validated_decisions = list(raw.pending_decisions)

    # 1. Verify every confirmed requirement has valid, unfabricated verbatim evidence.
    for idx, req in enumerate(raw.confirmed_requirements, start=1):
        span = find_evidence_span(original_request, req.evidence_quote)
        if span is None:
            validation_notes.append(
                f"Downgraded unverified requirement '{req.requirement}' because quotation '{req.evidence_quote}' was not found in the original request."
            )
            validated_decisions.append(
                PendingDecision(
                    id=f"dec-val-{idx}",
                    decision=f"Confirm whether '{req.requirement}' is required",
                    options_or_context="Proposed during analysis without a matching quotation in the client request.",
                    owner="Client",
                    source_label="Awaiting Confirmation",
                )
            )
            continue

        matched_quote, _, _ = span
        assumption_reason = _has_ungrounded_assumption(req.requirement, original_request)
        if assumption_reason:
            validation_notes.append(
                f"Downgraded '{req.requirement}' to Pending Decisions: {assumption_reason}"
            )
            validated_decisions.append(
                PendingDecision(
                    id=f"dec-assume-{idx}",
                    decision=req.requirement,
                    options_or_context=f"Downgraded by validation: {assumption_reason}",
                    owner="Client",
                    source_label="Awaiting Confirmation",
                )
            )
            continue

        if _is_purely_subjective_claim(req.requirement, matched_quote):
            validation_notes.append(
                f"Moved subjective phrase '{matched_quote}' from Confirmed Requirements to Unclear Statements."
            )
            validated_unclear.append(
                UnclearStatement(
                    id=f"unc-subj-{idx}",
                    phrase=matched_quote,
                    why_ambiguous="Subjective quality descriptor without measurable criteria.",
                    clarification_required=f"Ask the client to define concrete expectations for '{matched_quote}'.",
                    source_label="Client Provided",
                )
            )
            continue

        validated_confirmed.append(
            ConfirmedRequirement(
                id=req.id or f"req-{idx}",
                requirement=_normalize_whitespace(req.requirement),
                evidence_quote=matched_quote,
                explanation=_normalize_whitespace(req.explanation)
                or "Explicitly stated in the client request.",
                source_label="Client Provided",
            )
        )

    validated_confirmed, dup_req_count = _deduplicate_confirmed(validated_confirmed)
    if dup_req_count:
        validation_notes.append(f"Removed {dup_req_count} duplicate confirmed requirement(s).")

    # 2. Validate unclear statements trace back to request when possible and have meaningful explanations.
    cleaned_unclear: list[UnclearStatement] = []
    for idx, item in enumerate(validated_unclear, start=1):
        phrase_clean = _normalize_whitespace(item.phrase)
        if not phrase_clean:
            continue
        span = find_evidence_span(original_request, phrase_clean)
        matched_phrase = span[0] if span else phrase_clean
        why = _normalize_whitespace(item.why_ambiguous)
        clar = _normalize_whitespace(item.clarification_required)
        if not why or len(why) < 8:
            why = f"The term '{matched_phrase}' can be interpreted in multiple ways without defined criteria."
        if not clar or len(clar) < 8:
            clar = f"Clarify exact measurable scope for '{matched_phrase}'."
        cleaned_unclear.append(
            UnclearStatement(
                id=item.id or f"unc-{idx}",
                phrase=matched_phrase,
                why_ambiguous=why,
                clarification_required=clar,
                source_label="Client Provided" if span else "AI Suggested",
            )
        )
    cleaned_unclear = _deduplicate_unclear(cleaned_unclear)

    # 3. Clean & deduplicate missing information, pending decisions, deliverables, questions, risks.
    cleaned_missing = _deduplicate_missing(
        [
            MissingInformation(
                id=m.id or f"mis-{i}",
                topic=_normalize_whitespace(m.topic),
                why_needed=_normalize_whitespace(m.why_needed),
                impact=m.impact,
                source_label="AI Suggested",
            )
            for i, m in enumerate(validated_missing, start=1)
            if m.topic.strip()
        ]
    )

    cleaned_decisions = _deduplicate_decisions(
        [
            PendingDecision(
                id=d.id or f"dec-{i}",
                decision=_normalize_whitespace(d.decision),
                options_or_context=_normalize_whitespace(d.options_or_context),
                owner=_normalize_whitespace(d.owner) or "Client",
                source_label="Awaiting Confirmation",
            )
            for i, d in enumerate(validated_decisions, start=1)
            if d.decision.strip()
        ]
    )

    cleaned_deliverables = _deduplicate_deliverables(
        [
            DeliverableItem(
                id=d.id or f"del-{i}",
                title=_normalize_whitespace(d.title),
                description=_normalize_whitespace(d.description),
                completed=bool(d.completed),
                source_label=d.source_label if d.source_label != "Client Provided" else "AI Suggested",
            )
            for i, d in enumerate(raw.deliverables, start=1)
            if d.title.strip()
        ]
    )

    cleaned_questions = _deduplicate_questions(
        [
            ClientQuestion(
                id=q.id or f"q-{i}",
                question=_normalize_whitespace(q.question),
                priority=q.priority,
                addresses=_normalize_whitespace(q.addresses) or "Project scope clarification",
                source_label="Awaiting Confirmation",
            )
            for i, q in enumerate(raw.client_questions, start=1)
            if q.question.strip()
        ]
    )

    cleaned_risks = _deduplicate_risks(
        [
            ProjectRisk(
                id=r.id or f"risk-{i}",
                risk=_normalize_whitespace(r.risk),
                reason=_normalize_whitespace(r.reason),
                mitigation=_normalize_whitespace(r.mitigation),
                severity=r.severity,
                source_label="AI Suggested",
            )
            for i, r in enumerate(raw.project_risks, start=1)
            if r.risk.strip()
        ]
    )

    # 4. Build traceable evidence index strictly from verified spans in original_request.
    evidence: list[EvidenceItem] = []
    for req in validated_confirmed:
        span = find_evidence_span(original_request, req.evidence_quote)
        if span:
            matched, start, end = span
            evidence.append(
                EvidenceItem(
                    quote=matched,
                    start_index=start,
                    end_index=end,
                    supports_category="confirmed_requirement",
                    item_id=req.id,
                )
            )
    for unc in cleaned_unclear:
        span = find_evidence_span(original_request, unc.phrase)
        if span:
            matched, start, end = span
            evidence.append(
                EvidenceItem(
                    quote=matched,
                    start_index=start,
                    end_index=end,
                    supports_category="unclear_statement",
                    item_id=unc.id,
                )
            )

    # 5. Sanitize Project Brief so no assumptions leak into confirmed fields.
    brief, brief_notes = _sanitize_brief(
        raw.project_brief,
        original_request,
        validated_confirmed,
        cleaned_decisions,
        cleaned_deliverables,
    )
    validation_notes.extend(brief_notes)

    metadata = AnalysisMetadata(
        engine="gemini" if engine == "gemini" else "fallback",
        model=model,
        web_research_used=web_research_used,
        web_research_available=web_research_available,
        validation_notes=validation_notes,
        analyzed_at=datetime.now(timezone.utc).isoformat(),
        fallback_reason=fallback_reason,
    )

    return AnalysisResult(
        project_type=_normalize_whitespace(raw.project_type) or "General Software Project",
        original_request=original_request,
        confirmed_requirements=validated_confirmed,
        unclear_statements=cleaned_unclear,
        missing_information=cleaned_missing,
        pending_decisions=cleaned_decisions,
        evidence=evidence,
        project_brief=brief,
        deliverables=cleaned_deliverables,
        client_questions=cleaned_questions,
        project_risks=cleaned_risks,
        external_references=external_references or [],
        metadata=metadata,
    )
