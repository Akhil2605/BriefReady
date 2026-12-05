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
    ItemStatus,
    MissingInformation,
    PendingDecision,
    ProjectBrief,
    ProjectRisk,
    ReadinessSummary,
    ReplyProposalItem,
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

    Handles exact, Unicode case-insensitive, and whitespace-normalized matching.
    Returns (matched_text, start_offset, end_offset) or None if not found.
    """
    cleaned = quote.strip().strip("\"'`“”‘’")
    if len(cleaned) < 2 or not original_request:
        return None

    # 1. Exact substring match
    idx = original_request.find(cleaned)
    if idx != -1:
        end = idx + len(cleaned)
        return original_request[idx:end], idx, end

    # 2. Direct Unicode case-insensitive match preserving original offsets
    m_ci = re.search(re.escape(cleaned), original_request, re.IGNORECASE)
    if m_ci:
        return original_request[m_ci.start() : m_ci.end()], m_ci.start(), m_ci.end()

    # 3. Whitespace-normalized Unicode token match (handles multi-spaces/newlines)
    tokens = [t for t in re.split(r"\s+", cleaned) if t]
    if tokens:
        pattern = r"\s+".join(re.escape(t) for t in tokens)
        m_ws = re.search(pattern, original_request, re.IGNORECASE)
        if m_ws:
            return original_request[m_ws.start() : m_ws.end()], m_ws.start(), m_ws.end()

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
        matched_quote, start_off, end_off = span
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
                status="confirmed",
                start_offset=start_off,
                end_offset=end_off,
                evidence_verified=True,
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
                f"Downgraded unverified requirement '{req.requirement}' to Assumed because quotation '{req.evidence_quote}' was not found in the original request."
            )
            validated_decisions.append(
                PendingDecision(
                    id=f"dec-val-{idx}",
                    decision=req.requirement,
                    options_or_context="Downgraded from Confirmed to Assumed: evidence quotation was not found in the original client request.",
                    owner="Client",
                    source_label="AI Suggested",
                    status="assumed",
                    evidence_quote=req.evidence_quote,
                    start_offset=None,
                    end_offset=None,
                    evidence_verified=False,
                )
            )
            continue

        matched_quote, start_off, end_off = span
        assumption_reason = _has_ungrounded_assumption(req.requirement, original_request)
        if assumption_reason:
            validation_notes.append(
                f"Downgraded '{req.requirement}' to Assumed (AI Suggested): {assumption_reason}"
            )
            validated_decisions.append(
                PendingDecision(
                    id=f"dec-assume-{idx}",
                    decision=req.requirement,
                    options_or_context=f"Downgraded by validation: {assumption_reason}",
                    owner="Client",
                    source_label="AI Suggested",
                    status="assumed",
                    evidence_quote=req.evidence_quote,
                    start_offset=start_off,
                    end_offset=end_off,
                    evidence_verified=False,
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
                    status="unclear",
                    start_offset=start_off,
                    end_offset=end_off,
                    evidence_verified=True,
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
                status="confirmed",
                start_offset=start_off,
                end_offset=end_off,
                evidence_verified=True,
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
                status="unclear",
                start_offset=span[1] if span else None,
                end_offset=span[2] if span else None,
                evidence_verified=bool(span),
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
                status="missing",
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
                source_label=d.source_label,
                status="assumed",
                evidence_quote=d.evidence_quote,
                start_offset=d.start_offset,
                end_offset=d.end_offset,
                evidence_verified=bool(d.evidence_verified),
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
                linked_item_id=q.linked_item_id,
            )
            for i, q in enumerate(raw.client_questions, start=1)
            if q.question.strip()
        ]
    )
    cleaned_questions = _link_questions_to_items(
        cleaned_questions, cleaned_unclear, cleaned_missing, cleaned_decisions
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
        if req.evidence_verified and req.start_offset is not None and req.end_offset is not None:
            evidence.append(
                EvidenceItem(
                    quote=req.evidence_quote,
                    start_index=req.start_offset,
                    end_index=req.end_offset,
                    start_offset=req.start_offset,
                    end_offset=req.end_offset,
                    evidence_verified=True,
                    supports_category="confirmed_requirement",
                    item_id=req.id,
                )
            )
    for unc in cleaned_unclear:
        if unc.evidence_verified and unc.start_offset is not None and unc.end_offset is not None:
            evidence.append(
                EvidenceItem(
                    quote=unc.phrase,
                    start_index=unc.start_offset,
                    end_index=unc.end_offset,
                    start_offset=unc.start_offset,
                    end_offset=unc.end_offset,
                    evidence_verified=True,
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

    readiness = compute_readiness_score(
        validated_confirmed,
        cleaned_unclear,
        cleaned_missing,
        cleaned_decisions,
        cleaned_questions,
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
        readiness=readiness,
        metadata=metadata,
    )


_STOPWORDS = {
    "the", "a", "an", "is", "are", "was", "were", "be", "to", "of", "in",
    "on", "for", "and", "or", "with", "that", "this", "what", "which", "who",
    "when", "where", "how", "should", "must", "need", "needs", "client",
    "project", "required", "missing", "clarify", "confirm", "specify",
}

_PRIORITY_WEIGHTS: dict[str, int] = {
    "Critical": 3,
    "Important": 2,
    "Optional": 1,
}

_VAGUE_REPLY_RE = re.compile(
    r"\b(?:maybe|tbd|to\s+be\s+decided|later|not\s+sure|unsure|let\s+you\s+know|"
    r"depends|probably|whatever|anything\s+works|up\s+to\s+you|asap|soon|quick(?:ly)?|"
    r"fast|modern|attractive|nice|clean|sleek|good|great|easy\s+to\s+use|"
    r"user[- ]friendly|intuitive|scalable|robust|flexible|looks\s+good|not\s+decided|"
    r"undecided|no\s+idea|same\s+as\s+before)\b",
    re.IGNORECASE,
)

_CONCRETE_REPLY_SIGNAL_RE = re.compile(
    r"(?:\d|\$|₹|€|£|\b(?:home|about|contact|pricing|catalog|cart|checkout|login|register|"
    r"signup|dashboard|profile|admin|search|faq|privacy|terms|upi|stripe|paypal|"
    r"razorpay|python|sqlite|postgres|postgresql|mysql|mongodb|react|next\.?js|flask|"
    r"django|aws|vercel|render|android|ios|web|mobile|wcag|oauth|jwt|english|hindi|"
    r"spanish|b2b|b2c|monday|tuesday|wednesday|thursday|friday|january|february|"
    r"march|april|may|june|july|august|september|october|november|december|yes|no)\b)",
    re.IGNORECASE,
)


def _meaningful_tokens(text: str) -> set[str]:
    return {t for t in _tokenize(text) if len(t) > 2 and t not in _STOPWORDS}


def _match_question_for_item(
    item_id: str,
    item_text: str,
    questions: list[ClientQuestion],
) -> ClientQuestion | None:
    for q in questions:
        if q.linked_item_id and q.linked_item_id == item_id:
            return q

    item_tokens = _meaningful_tokens(item_text)
    if not item_tokens:
        return None

    best_q: ClientQuestion | None = None
    best_score = 0.0
    for q in questions:
        q_tokens = _meaningful_tokens(f"{q.addresses} {q.question}")
        if not q_tokens:
            continue
        overlap = len(item_tokens & q_tokens)
        if overlap == 0:
            continue
        sim = overlap / max(1, min(len(item_tokens), len(q_tokens)))
        if (overlap >= 2 or sim >= 0.4) and sim > best_score:
            best_score = sim
            best_q = q
    return best_q


def _link_questions_to_items(
    questions: list[ClientQuestion],
    unclear: list[UnclearStatement],
    missing: list[MissingInformation],
    pending: list[PendingDecision],
) -> list[ClientQuestion]:
    open_candidates: list[tuple[str, str]] = (
        [(u.id, f"{u.phrase} {u.clarification_required}") for u in unclear]
        + [(m.id, f"{m.topic} {m.why_needed}") for m in missing]
        + [(p.id, f"{p.decision} {p.options_or_context}") for p in pending]
    )
    linked: list[ClientQuestion] = []
    for q in questions:
        if q.linked_item_id:
            linked.append(q)
            continue
        q_tokens = _meaningful_tokens(f"{q.addresses} {q.question}")
        best_id: str | None = None
        best_sim = 0.0
        for item_id, item_text in open_candidates:
            it = _meaningful_tokens(item_text)
            if not it or not q_tokens:
                continue
            overlap = len(q_tokens & it)
            if overlap == 0:
                continue
            sim = overlap / max(1, min(len(q_tokens), len(it)))
            if (overlap >= 2 or sim >= 0.4) and sim > best_sim:
                best_sim = sim
                best_id = item_id
        linked.append(q.model_copy(update={"linked_item_id": best_id}))
    return linked


def compute_readiness_score(
    confirmed: list[ConfirmedRequirement],
    unclear: list[UnclearStatement],
    missing: list[MissingInformation],
    pending: list[PendingDecision],
    questions: list[ClientQuestion],
) -> ReadinessSummary:
    """Compute deterministic readiness score strictly from weighted item counts."""
    confirmed_weight = 0
    for c in confirmed:
        q = _match_question_for_item(c.id, f"{c.requirement} {c.evidence_quote}", questions)
        w = _PRIORITY_WEIGHTS.get(q.priority, 2) if q else 2
        confirmed_weight += w

    open_weight = 0
    for u in unclear:
        q = _match_question_for_item(u.id, f"{u.phrase} {u.clarification_required}", questions)
        open_weight += _PRIORITY_WEIGHTS.get(q.priority, 2) if q else 2

    for m in missing:
        q = _match_question_for_item(m.id, f"{m.topic} {m.why_needed}", questions)
        fallback_w = _PRIORITY_WEIGHTS.get(m.impact, 2)
        open_weight += _PRIORITY_WEIGHTS.get(q.priority, fallback_w) if q else fallback_w

    for p in pending:
        q = _match_question_for_item(p.id, f"{p.decision} {p.options_or_context}", questions)
        open_weight += _PRIORITY_WEIGHTS.get(q.priority, 2) if q else 2

    total_weight = confirmed_weight + open_weight
    confirmed_count = len(confirmed)
    total_count = confirmed_count + len(unclear) + len(missing) + len(pending)

    if total_weight == 0 or total_count == 0:
        score = 0
    else:
        score = max(0, min(100, round((confirmed_weight / total_weight) * 100)))

    if score <= 39:
        band = "Not ready"
    elif score <= 74:
        band = "Needs clarification"
    else:
        band = "Ready to plan"

    return ReadinessSummary(
        score=score,
        band=band,  # type: ignore[arg-type]
        confirmed_count=confirmed_count,
        total_count=total_count,
        confirmed_weight=confirmed_weight,
        total_weight=total_weight,
        label=f"{confirmed_count} of {total_count} details confirmed",
    )


def is_vague_reply_answer(quote: str) -> bool:
    """Return True if reply snippet lacks measurable/concrete scope criteria."""
    cleaned = _normalize_whitespace(quote)
    if len(cleaned) < 2:
        return True
    if _is_purely_subjective_claim(cleaned, cleaned):
        return True
    if _VAGUE_REPLY_RE.search(cleaned) and not _CONCRETE_REPLY_SIGNAL_RE.search(cleaned):
        return True
    # Pure negation / deferral without specifics
    low = cleaned.lower()
    if low in {"none", "n/a", "skip", "unknown", "tbd", "later"}:
        return True
    return False


def verify_reply_proposals(
    raw_proposals: list[tuple[str, ItemStatus, str, str]],
    client_reply: str,
    confirmed: list[ConfirmedRequirement],
    unclear: list[UnclearStatement],
    missing: list[MissingInformation],
    pending: list[PendingDecision],
    questions: list[ClientQuestion],
) -> tuple[list[ReplyProposalItem], ReadinessSummary, ReadinessSummary]:
    """Verify every proposed reply quote against client_reply and enforce readiness math."""
    open_lookup: dict[str, tuple[str, str, ItemStatus]] = {}
    for u in unclear:
        open_lookup[u.id] = ("unclear", u.phrase, "unclear")
    for m in missing:
        open_lookup[m.id] = ("missing", m.topic, "missing")
    for p in pending:
        open_lookup[p.id] = ("assumed", p.decision, "assumed")

    verified_items: list[ReplyProposalItem] = []
    seen_ids: set[str] = set()

    for item_id, proposed_status, raw_quote, reason in raw_proposals:
        if item_id in seen_ids or item_id not in open_lookup:
            continue
        seen_ids.add(item_id)
        category, item_label, old_status = open_lookup[item_id]
        span = find_evidence_span(client_reply, raw_quote)

        if span is None:
            verified_items.append(
                ReplyProposalItem(
                    item_id=item_id,
                    category=category,  # type: ignore[arg-type]
                    item_label=item_label,
                    old_status=old_status,
                    new_status=old_status,
                    reply_quote=raw_quote.strip(),
                    quote_verified=False,
                    start_offset=None,
                    end_offset=None,
                    reason=(
                        "Quotation was not found verbatim in the client's reply; status kept unchanged."
                        if raw_quote.strip()
                        else "No supporting answer found in the client's reply."
                    ),
                    can_accept=False,
                )
            )
            continue

        matched_quote, start_off, end_off = span
        vague = is_vague_reply_answer(matched_quote)
        if vague and proposed_status == "confirmed":
            verified_items.append(
                ReplyProposalItem(
                    item_id=item_id,
                    category=category,  # type: ignore[arg-type]
                    item_label=item_label,
                    old_status=old_status,
                    new_status="unclear",
                    reply_quote=matched_quote,
                    quote_verified=True,
                    start_offset=start_off,
                    end_offset=end_off,
                    reason="Reply phrase remains subjective or non-committal without concrete specs; status stays Unclear.",
                    can_accept=(old_status != "unclear"),
                )
            )
            continue

        effective_status: ItemStatus = proposed_status
        verified_items.append(
            ReplyProposalItem(
                item_id=item_id,
                category=category,  # type: ignore[arg-type]
                item_label=item_label,
                old_status=old_status,
                new_status=effective_status,
                reply_quote=matched_quote,
                quote_verified=True,
                start_offset=start_off,
                end_offset=end_off,
                reason=_normalize_whitespace(reason) or "Supported directly by quotation from client reply.",
                can_accept=(effective_status != old_status and effective_status in {"confirmed", "unclear"}),
            )
        )

    before_readiness = compute_readiness_score(confirmed, unclear, missing, pending, questions)

    # Simulate accepting all verified upgrades for accurate before/after score comparison.
    sim_confirmed = list(confirmed)
    sim_unclear = list(unclear)
    sim_missing = list(missing)
    sim_pending = list(pending)
    upgraded_to_confirmed = {
        p.item_id: p for p in verified_items if p.can_accept and p.new_status == "confirmed"
    }
    moved_to_unclear = {
        p.item_id: p for p in verified_items if p.can_accept and p.new_status == "unclear"
    }

    for pid, prop in upgraded_to_confirmed.items():
        sim_confirmed.append(
            ConfirmedRequirement(
                id=pid,
                requirement=prop.item_label,
                evidence_quote=prop.reply_quote,
                explanation=prop.reason,
                source_label="Client Provided",
                status="confirmed",
                start_offset=prop.start_offset,
                end_offset=prop.end_offset,
                evidence_verified=True,
            )
        )
    sim_unclear = [u for u in sim_unclear if u.id not in upgraded_to_confirmed]
    sim_missing_kept: list[MissingInformation] = []
    for m in sim_missing:
        if m.id in upgraded_to_confirmed:
            continue
        if m.id in moved_to_unclear:
            p = moved_to_unclear[m.id]
            sim_unclear.append(
                UnclearStatement(
                    id=m.id,
                    phrase=p.reply_quote or m.topic,
                    why_ambiguous=p.reason,
                    clarification_required=m.why_needed,
                    source_label="Client Provided",
                    status="unclear",
                    evidence_verified=False,
                )
            )
            continue
        sim_missing_kept.append(m)

    sim_pending_kept: list[PendingDecision] = []
    for pd in sim_pending:
        if pd.id in upgraded_to_confirmed:
            continue
        if pd.id in moved_to_unclear:
            p = moved_to_unclear[pd.id]
            sim_unclear.append(
                UnclearStatement(
                    id=pd.id,
                    phrase=p.reply_quote or pd.decision,
                    why_ambiguous=p.reason,
                    clarification_required=pd.options_or_context,
                    source_label="Client Provided",
                    status="unclear",
                    evidence_verified=False,
                )
            )
            continue
        sim_pending_kept.append(pd)

    after_readiness = compute_readiness_score(
        sim_confirmed, sim_unclear, sim_missing_kept, sim_pending_kept, questions
    )

    return verified_items, before_readiness, after_readiness
