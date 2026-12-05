"""Unit tests for the Python validation and evidence-grounding engine."""

from backend.schemas import (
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
from backend.validator import find_evidence_span, validate_and_build_result


def _sample_brief(**overrides) -> ProjectBrief:
    base = {
        "project_title": "Website Project",
        "project_overview": "Build a website.",
        "project_objective": "Not specified",
        "target_audience": "Not specified",
        "confirmed_requirements": "Build a website.",
        "required_pages_or_modules": "Not specified",
        "feature_requirements": "Not specified",
        "technical_requirements": "Not specified",
        "deliverables": "Design and build",
        "timeline": "Not specified",
        "constraints_and_dependencies": "Not specified",
        "acceptance_criteria": "Not specified",
        "pending_decisions": "Select stack",
        "unresolved_fields": [],
    }
    base.update(overrides)
    return ProjectBrief(**base)


def test_find_evidence_span_exact_and_case_insensitive():
    req = "Create an e-commerce website for clothing. Deliver within two months."
    span = find_evidence_span(req, "E-COMMERCE WEBSITE FOR CLOTHING")
    assert span is not None
    assert span[0] == "e-commerce website for clothing"
    assert span[1] >= 0 and span[2] > span[1]


def test_downgrades_fabricated_quote_and_unstated_tech_and_timeline():
    orig = "Build a modern website quickly. It should look attractive and be easy to use."
    extraction = GeminiExtractionOutput(
        project_type="Website Development",
        confirmed_requirements=[
            ConfirmedRequirement(
                id="req-1",
                requirement="Build a website.",
                evidence_quote="website",
                explanation="Explicitly requested.",
            ),
            ConfirmedRequirement(
                id="req-2",
                requirement="Use React and PostgreSQL with a $5,000 budget.",
                evidence_quote="website",
                explanation="Hallucinated tech and budget.",
            ),
            ConfirmedRequirement(
                id="req-3",
                requirement="Include an admin dashboard.",
                evidence_quote="admin dashboard with analytics",
                explanation="Non-existent quotation.",
            ),
            ConfirmedRequirement(
                id="req-4",
                requirement="Must look modern",
                evidence_quote="modern",
                explanation="Subjective adjective treated as confirmed requirement.",
            ),
        ],
        unclear_statements=[
            UnclearStatement(
                id="unc-1",
                phrase="modern",
                why_ambiguous="Visual style is undefined.",
                clarification_required="Ask for style examples.",
            )
        ],
        missing_information=[
            MissingInformation(
                id="mis-1",
                topic="Required pages",
                why_needed="Needed to scope navigation and templates.",
                impact="Critical",
            ),
            MissingInformation(
                id="mis-2",
                topic="Required pages",
                why_needed="Duplicate topic entry.",
                impact="Important",
            ),
        ],
        pending_decisions=[],
        project_brief=_sample_brief(
            technical_requirements="React, Tailwind CSS, and AWS hosting",
            timeline="3 weeks",
        ),
        deliverables=[
            DeliverableItem(id="del-1", title="Confirm pages", description="Finalize page map.")
        ],
        client_questions=[
            ClientQuestion(
                id="q-1",
                question="Which pages should the website include?",
                priority="Critical",
                addresses="Missing required pages",
            ),
            ClientQuestion(
                id="q-2",
                question="Which pages should the website include?",
                priority="Optional",
                addresses="Duplicate",
            ),
        ],
        project_risks=[
            ProjectRisk(
                id="r-1",
                risk="Scope mismatch",
                reason="Vague goals.",
                mitigation="Confirm pages first.",
                severity="High",
            )
        ],
    )

    result = validate_and_build_result(
        extraction, orig, engine="gemini", model="gemini-4-hydrogen"
    )

    # Only req-1 survives as confirmed
    assert len(result.confirmed_requirements) == 1
    assert result.confirmed_requirements[0].requirement == "Build a website."
    assert result.confirmed_requirements[0].evidence_quote == "website"

    # Fabricated timeline and tech stack were stripped from brief
    assert "3 weeks" not in result.project_brief.timeline
    assert "aws" not in result.project_brief.technical_requirements.lower()
    assert "react" not in result.project_brief.technical_requirements.lower()
    assert "timeline" in result.project_brief.unresolved_fields
    assert "technical_requirements" in result.project_brief.unresolved_fields

    # Downgraded items appear in pending_decisions / unclear_statements and validation_notes
    assert len(result.pending_decisions) >= 2
    assert len(result.missing_information) == 1
    assert len(result.client_questions) == 1
    assert any("Downgraded" in note for note in result.metadata.validation_notes)
    assert any(ev.quote == "website" for ev in result.evidence)


def test_downgrades_unstated_industry_vertical_on_generic_ecommerce():
    orig = "Create an e-commerce website."
    extraction = GeminiExtractionOutput(
        project_type="E-Commerce Website",
        confirmed_requirements=[
            ConfirmedRequirement(
                id="req-1",
                requirement="Create an e-commerce website.",
                evidence_quote="Create an e-commerce website.",
                explanation="Explicit request.",
            ),
            ConfirmedRequirement(
                id="req-2",
                requirement="Sell clothing items with size filters.",
                evidence_quote="e-commerce website",
                explanation="Hallucinated clothing vertical.",
            ),
        ],
        unclear_statements=[],
        missing_information=[],
        pending_decisions=[],
        project_brief=_sample_brief(project_title="E-Commerce Website"),
        deliverables=[],
        client_questions=[],
        project_risks=[],
    )

    res = validate_and_build_result(
        extraction, orig, engine="gemini", model="gemini-3.5-flash-lite"
    )
    assert len(res.confirmed_requirements) == 1
    assert "clothing" not in res.confirmed_requirements[0].requirement.lower()
    assert any("industry" in note.lower() for note in res.metadata.validation_notes)


def test_evidence_offsets_whitespace_unicode_and_downgrade():
    orig = "Build   a web   portal for हिंदी\nusers quickly."
    extraction = GeminiExtractionOutput(
        project_type="Web Portal",
        confirmed_requirements=[
            ConfirmedRequirement(
                id="req-ws",
                requirement="Build a web portal for हिंदी users.",
                evidence_quote="a web portal for हिंदी users",
                explanation="Multi-space and newline normalized quote.",
            ),
            ConfirmedRequirement(
                id="req-bad",
                requirement="Support native iOS offline sync.",
                evidence_quote="offline iOS native app",
                explanation="Quote not present in request.",
            ),
        ],
        unclear_statements=[
            UnclearStatement(
                id="unc-1",
                phrase="quickly",
                why_ambiguous="No timeline.",
                clarification_required="Provide a launch date.",
            )
        ],
        missing_information=[],
        pending_decisions=[],
        project_brief=_sample_brief(),
        deliverables=[],
        client_questions=[],
        project_risks=[],
    )
    res = validate_and_build_result(
        extraction, orig, engine="gemini", model="gemini-3.5-flash-lite"
    )

    assert len(res.confirmed_requirements) == 1
    c = res.confirmed_requirements[0]
    assert c.evidence_verified is True
    assert c.status == "confirmed"
    assert c.start_offset is not None and c.end_offset is not None
    assert orig[c.start_offset : c.end_offset] == c.evidence_quote

    # Missing quote downgraded to Assumed with evidence_verified=False and quote untouched
    downgraded = [d for d in res.pending_decisions if d.evidence_quote == "offline iOS native app"]
    assert len(downgraded) == 1
    assert downgraded[0].status == "assumed"
    assert downgraded[0].evidence_verified is False
    assert downgraded[0].start_offset is None and downgraded[0].end_offset is None
    assert downgraded[0].evidence_quote == "offline iOS native app"

    # Unclear phrase offset verified cleanly
    assert len(res.unclear_statements) == 1
    u = res.unclear_statements[0]
    assert u.evidence_verified is True
    assert u.start_offset is not None and u.end_offset is not None
    assert orig[u.start_offset : u.end_offset] == "quickly"


def test_find_evidence_span_overlapping_and_altered_quote():
    orig = "Build a secure customer portal with login."
    s1 = find_evidence_span(orig, "customer portal with login")
    s2 = find_evidence_span(orig, "portal with")
    altered = find_evidence_span(orig, "customer dashboard with login")
    assert s1 is not None and s2 is not None
    # s2 overlaps cleanly inside s1
    assert s1[1] <= s2[1] < s2[2] <= s1[2]
    assert altered is None
