"""Pydantic schemas for Gemini extraction, Python validation, and REST API responses."""

from __future__ import annotations

from typing import Literal
from pydantic import BaseModel, Field

SourceLabel = Literal[
    "Client Provided",
    "AI Suggested",
    "External Reference",
    "Awaiting Confirmation",
]

PriorityLevel = Literal["Critical", "Important", "Optional"]
SeverityLevel = Literal["High", "Medium", "Low"]
ItemStatus = Literal["confirmed", "unclear", "missing", "assumed"]


class ConfirmedRequirement(BaseModel):
    id: str = Field(description="Short unique identifier such as req-1.")
    requirement: str = Field(description="Clear requirement directly supported by the client request.")
    evidence_quote: str = Field(
        description="Exact verbatim quotation copied from the original client request supporting this requirement."
    )
    explanation: str = Field(description="Concise explanation of what the client explicitly requested.")
    source_label: SourceLabel = Field(default="Client Provided")
    status: ItemStatus = Field(default="confirmed")
    start_offset: int | None = Field(default=None)
    end_offset: int | None = Field(default=None)
    evidence_verified: bool = Field(default=False)


class UnclearStatement(BaseModel):
    id: str = Field(description="Short unique identifier such as unc-1.")
    phrase: str = Field(description="Exact ambiguous word or phrase from the original request.")
    why_ambiguous: str = Field(description="Why this phrasing can be interpreted in multiple ways.")
    clarification_required: str = Field(description="Specific detail the client must define.")
    source_label: SourceLabel = Field(default="Client Provided")
    status: ItemStatus = Field(default="unclear")
    start_offset: int | None = Field(default=None)
    end_offset: int | None = Field(default=None)
    evidence_verified: bool = Field(default=False)


class MissingInformation(BaseModel):
    id: str = Field(description="Short unique identifier such as mis-1.")
    topic: str = Field(description="Missing scope area relevant to this project type.")
    why_needed: str = Field(description="Why this detail is needed before work begins.")
    impact: PriorityLevel = Field(description="Critical, Important, or Optional.")
    source_label: SourceLabel = Field(default="AI Suggested")
    status: ItemStatus = Field(default="missing")


class PendingDecision(BaseModel):
    id: str = Field(description="Short unique identifier such as dec-1.")
    decision: str = Field(description="Decision requiring client confirmation before implementation.")
    options_or_context: str = Field(description="Context or options to evaluate with the client.")
    owner: str = Field(description="Who must approve (e.g. Client, Client & Delivery Team).")
    source_label: SourceLabel = Field(default="Awaiting Confirmation")
    status: ItemStatus = Field(default="assumed")
    evidence_quote: str = Field(default="")
    start_offset: int | None = Field(default=None)
    end_offset: int | None = Field(default=None)
    evidence_verified: bool = Field(default=False)


class EvidenceItem(BaseModel):
    quote: str = Field(description="Exact substring in original_request.")
    start_index: int = Field(description="0-based start offset in original_request, or -1 if normalized match.")
    end_index: int = Field(description="0-based exclusive end offset in original_request, or -1.")
    start_offset: int = Field(default=-1)
    end_offset: int = Field(default=-1)
    evidence_verified: bool = Field(default=True)
    supports_category: Literal["confirmed_requirement", "unclear_statement"]
    item_id: str


class ProjectBrief(BaseModel):
    project_title: str = Field(description="Concise working title reflecting the client request.")
    project_overview: str = Field(description="Short factual summary grounded strictly in the client request.")
    project_objective: str = Field(description="Stated goal, or Not specified if absent.")
    target_audience: str = Field(description="Stated audience/users, or Not specified if absent.")
    confirmed_requirements: str = Field(description="Bulleted summary of confirmed requirements, or Not specified.")
    required_pages_or_modules: str = Field(description="Explicitly requested pages/modules, or Not specified.")
    feature_requirements: str = Field(description="Explicitly requested functional capabilities, or Not specified.")
    technical_requirements: str = Field(description="Explicitly stated technical constraints/platforms, or Not specified.")
    deliverables: str = Field(description="Proposed deliverables awaiting client sign-off, or Not specified.")
    timeline: str = Field(description="Explicit deadline/timeline from request, or Not specified.")
    constraints_and_dependencies: str = Field(description="Stated constraints/dependencies, or Not specified.")
    acceptance_criteria: str = Field(description="Stated evaluation/success criteria, or Not specified.")
    pending_decisions: str = Field(description="Decisions awaiting approval before work begins.")
    unresolved_fields: list[str] = Field(
        default_factory=list,
        description="List of brief field keys containing Not specified or unresolved scope.",
    )


class DeliverableItem(BaseModel):
    id: str = Field(description="Short unique identifier such as del-1.")
    title: str = Field(description="Actionable deliverable item tailored to this request.")
    description: str = Field(description="Concise note on what completes this item.")
    completed: bool = Field(default=False)
    source_label: SourceLabel = Field(default="AI Suggested")


class ClientQuestion(BaseModel):
    id: str = Field(description="Short unique identifier such as q-1.")
    question: str = Field(description="Direct, plain-language question ready to send to the client.")
    priority: PriorityLevel = Field(description="Critical, Important, or Optional.")
    addresses: str = Field(description="Which unclear statement or missing requirement this question resolves.")
    source_label: SourceLabel = Field(default="Awaiting Confirmation")
    linked_item_id: str | None = Field(default=None)


class ReadinessSummary(BaseModel):
    score: int
    band: Literal["Not ready", "Needs clarification", "Ready to plan"]
    confirmed_count: int
    total_count: int
    confirmed_weight: int
    total_weight: int
    label: str


class ProjectRisk(BaseModel):
    id: str = Field(description="Short unique identifier such as risk-1.")
    risk: str = Field(description="Concrete delivery, scope, or quality risk if ambiguity remains unresolved.")
    reason: str = Field(description="Why this risk arises from the current request.")
    mitigation: str = Field(description="Recommended check or clarification before build.")
    severity: SeverityLevel = Field(description="High, Medium, or Low.")
    source_label: SourceLabel = Field(default="AI Suggested")


class ExternalReference(BaseModel):
    title: str
    url: str
    cited_text: str = ""
    retrieved_at: str = ""
    source_label: SourceLabel = "External Reference"


class AnalysisMetadata(BaseModel):
    engine: Literal["gemini", "fallback"]
    model: str
    web_research_used: bool = False
    web_research_available: bool = True
    validation_notes: list[str] = Field(default_factory=list)
    analyzed_at: str
    fallback_reason: str = ""


# --- Slim Schema Used Strictly for Fast Gemini JSON Extraction ---

class SlimConfirmedRequirement(BaseModel):
    requirement: str
    evidence_quote: str
    explanation: str


class SlimUnclearStatement(BaseModel):
    phrase: str
    why_ambiguous: str
    clarification_required: str


class SlimMissingInformation(BaseModel):
    topic: str
    why_needed: str
    impact: PriorityLevel


class SlimPendingDecision(BaseModel):
    decision: str
    options_or_context: str
    owner: str


class SlimBriefDraft(BaseModel):
    project_title: str
    project_overview: str
    project_objective: str
    target_audience: str
    required_pages_or_modules: str
    feature_requirements: str
    technical_requirements: str
    timeline: str
    constraints_and_dependencies: str
    acceptance_criteria: str


class SlimDeliverableItem(BaseModel):
    title: str
    description: str


class SlimClientQuestion(BaseModel):
    question: str
    priority: PriorityLevel
    addresses: str


class SlimProjectRisk(BaseModel):
    risk: str
    reason: str
    mitigation: str
    severity: SeverityLevel


class SlimGeminiExtractionOutput(BaseModel):
    """Streamlined schema omitting redundant IDs, labels, and duplicated text."""

    project_type: str
    confirmed_requirements: list[SlimConfirmedRequirement]
    unclear_statements: list[SlimUnclearStatement]
    missing_information: list[SlimMissingInformation]
    pending_decisions: list[SlimPendingDecision]
    brief_draft: SlimBriefDraft
    deliverables: list[SlimDeliverableItem]
    client_questions: list[SlimClientQuestion]
    project_risks: list[SlimProjectRisk]


class GeminiExtractionOutput(BaseModel):
    """Canonical internal extraction model passed to Python validator."""

    project_type: str = Field(description="Detected project domain/category, e.g., Website Development.")
    confirmed_requirements: list[ConfirmedRequirement]
    unclear_statements: list[UnclearStatement]
    missing_information: list[MissingInformation]
    pending_decisions: list[PendingDecision]
    project_brief: ProjectBrief
    deliverables: list[DeliverableItem]
    client_questions: list[ClientQuestion]
    project_risks: list[ProjectRisk]


def hydrate_slim_extraction(slim: SlimGeminiExtractionOutput) -> GeminiExtractionOutput:
    """Convert slim Gemini output into full GeminiExtractionOutput for Python validation."""
    confirmed = [
        ConfirmedRequirement(
            id=f"req-{idx}",
            requirement=item.requirement,
            evidence_quote=item.evidence_quote,
            explanation=item.explanation,
            source_label="Client Provided",
        )
        for idx, item in enumerate(slim.confirmed_requirements, start=1)
    ]
    unclear = [
        UnclearStatement(
            id=f"unc-{idx}",
            phrase=item.phrase,
            why_ambiguous=item.why_ambiguous,
            clarification_required=item.clarification_required,
            source_label="Client Provided",
        )
        for idx, item in enumerate(slim.unclear_statements, start=1)
    ]
    missing = [
        MissingInformation(
            id=f"mis-{idx}",
            topic=item.topic,
            why_needed=item.why_needed,
            impact=item.impact,
            source_label="AI Suggested",
        )
        for idx, item in enumerate(slim.missing_information, start=1)
    ]
    decisions = [
        PendingDecision(
            id=f"dec-{idx}",
            decision=item.decision,
            options_or_context=item.options_or_context,
            owner=item.owner,
            source_label="Awaiting Confirmation",
        )
        for idx, item in enumerate(slim.pending_decisions, start=1)
    ]
    deliverables = [
        DeliverableItem(
            id=f"del-{idx}",
            title=item.title,
            description=item.description,
            completed=False,
            source_label="AI Suggested",
        )
        for idx, item in enumerate(slim.deliverables, start=1)
    ]
    questions = [
        ClientQuestion(
            id=f"q-{idx}",
            question=item.question,
            priority=item.priority,
            addresses=item.addresses,
            source_label="Awaiting Confirmation",
        )
        for idx, item in enumerate(slim.client_questions, start=1)
    ]
    risks = [
        ProjectRisk(
            id=f"risk-{idx}",
            risk=item.risk,
            reason=item.reason,
            mitigation=item.mitigation,
            severity=item.severity,
            source_label="AI Suggested",
        )
        for idx, item in enumerate(slim.project_risks, start=1)
    ]

    draft = slim.brief_draft
    brief = ProjectBrief(
        project_title=draft.project_title,
        project_overview=draft.project_overview,
        project_objective=draft.project_objective,
        target_audience=draft.target_audience,
        confirmed_requirements="\n".join(f"- {c.requirement}" for c in confirmed) or "Not specified",
        required_pages_or_modules=draft.required_pages_or_modules,
        feature_requirements=draft.feature_requirements,
        technical_requirements=draft.technical_requirements,
        deliverables="\n".join(f"- {d.title}" for d in deliverables) or "Not specified",
        timeline=draft.timeline,
        constraints_and_dependencies=draft.constraints_and_dependencies,
        acceptance_criteria=draft.acceptance_criteria,
        pending_decisions="\n".join(f"- {d.decision}" for d in decisions) or "Not specified",
        unresolved_fields=[],
    )

    return GeminiExtractionOutput(
        project_type=slim.project_type,
        confirmed_requirements=confirmed,
        unclear_statements=unclear,
        missing_information=missing,
        pending_decisions=decisions,
        project_brief=brief,
        deliverables=deliverables,
        client_questions=questions,
        project_risks=risks,
    )


class AnalysisResult(BaseModel):
    project_type: str
    original_request: str
    confirmed_requirements: list[ConfirmedRequirement]
    unclear_statements: list[UnclearStatement]
    missing_information: list[MissingInformation]
    pending_decisions: list[PendingDecision]
    evidence: list[EvidenceItem]
    project_brief: ProjectBrief
    deliverables: list[DeliverableItem]
    client_questions: list[ClientQuestion]
    project_risks: list[ProjectRisk]
    external_references: list[ExternalReference] = Field(default_factory=list)
    readiness: ReadinessSummary | None = None
    metadata: AnalysisMetadata


class AnalyzeRequest(BaseModel):
    client_request: str
    use_web_research: bool = True
    use_fallback: bool = False


BRIEF_SECTION_KEYS = (
    "project_title",
    "project_overview",
    "project_objective",
    "target_audience",
    "confirmed_requirements",
    "required_pages_or_modules",
    "feature_requirements",
    "technical_requirements",
    "deliverables",
    "timeline",
    "constraints_and_dependencies",
    "acceptance_criteria",
    "pending_decisions",
)


class RegenerateSectionRequest(BaseModel):
    section_key: str
    original_request: str
    current_brief: dict[str, object]
    confirmed_requirements: list[dict[str, object]] = Field(default_factory=list)
    unclear_statements: list[dict[str, object]] = Field(default_factory=list)
    missing_information: list[dict[str, object]] = Field(default_factory=list)
    pending_decisions: list[dict[str, object]] = Field(default_factory=list)


class RegeneratedSectionOutput(BaseModel):
    content: str = Field(
        description="Updated factual text for the requested project brief section, or Not specified if absent."
    )
    is_unresolved: bool = Field(
        description="True if this section still depends on missing details or pending client decisions."
    )


WorkflowCategoryId = Literal[
    "project_lifecycle",
    "user_journey",
    "business_process",
    "development",
    "decision",
]
WorkflowNodeType = Literal["start", "process", "decision", "end"]
WorkflowNodeStatus = Literal["confirmed", "unclear", "missing", "pending", "assumed", "custom"]
WorkflowEdgeBranch = Literal["default", "yes", "no"]


class WorkflowDecisionBranch(BaseModel):
    condition: str
    yes_target: str = ""
    no_target: str = ""


WorkflowNodeSource = Literal["ai", "fallback", "user"]


class WorkflowNode(BaseModel):
    id: str
    type: WorkflowNodeType
    title: str
    description: str
    status: WorkflowNodeStatus = "assumed"
    source: WorkflowNodeSource = "ai"
    requirement_refs: list[str] = Field(default_factory=list)
    evidence_refs: list[str] = Field(default_factory=list)
    dependencies: list[str] = Field(default_factory=list)
    decision_branch: WorkflowDecisionBranch | None = None


class WorkflowEdge(BaseModel):
    id: str
    source: str
    target: str
    label: str = ""
    branch: WorkflowEdgeBranch = "default"


class WorkflowDefinition(BaseModel):
    category: WorkflowCategoryId
    title: str
    description: str
    nodes: list[WorkflowNode]
    edges: list[WorkflowEdge]
    decision_branches: list[dict[str, str]] = Field(default_factory=list)


class WorkflowCategoryAvailability(BaseModel):
    category: WorkflowCategoryId
    label: str
    supported: bool
    reason: str


class WorkflowGenerationRequest(BaseModel):
    original_request: str
    project_type: str = ""
    confirmed_requirements: list[dict[str, object]] = Field(default_factory=list)
    unclear_statements: list[dict[str, object]] = Field(default_factory=list)
    missing_information: list[dict[str, object]] = Field(default_factory=list)
    pending_decisions: list[dict[str, object]] = Field(default_factory=list)
    deliverables: list[dict[str, object]] = Field(default_factory=list)
    project_brief: dict[str, object] = Field(default_factory=dict)
    use_fallback: bool = False


class WorkflowGenerationResponse(BaseModel):
    workflows: list[WorkflowDefinition]
    categories: list[WorkflowCategoryAvailability]
    engine: Literal["gemini", "fallback"]
    model: str
    generated_at: str
    validation_notes: list[str] = Field(default_factory=list)


class SlimWorkflowNode(BaseModel):
    id: str
    type: WorkflowNodeType
    title: str
    description: str
    requirement_refs: list[str] = Field(
        default_factory=list,
        description="IDs from confirmed_requirements, unclear_statements, missing_information, or pending_decisions.",
    )
    evidence_refs: list[str] = Field(default_factory=list)


class SlimWorkflowEdge(BaseModel):
    source: str
    target: str
    label: str = ""
    branch: WorkflowEdgeBranch = "default"


class SlimWorkflowItem(BaseModel):
    category: WorkflowCategoryId
    title: str
    description: str
    nodes: list[SlimWorkflowNode]
    edges: list[SlimWorkflowEdge]


class SlimWorkflowsOutput(BaseModel):
    """Compact schema for fast Gemini text-JSON workflow synthesis."""

    workflows: list[SlimWorkflowItem]


class ReplyProposalItem(BaseModel):
    item_id: str
    category: Literal["unclear", "missing", "assumed"]
    item_label: str
    old_status: ItemStatus
    new_status: ItemStatus
    reply_quote: str = ""
    quote_verified: bool = False
    start_offset: int | None = None
    end_offset: int | None = None
    reason: str = ""
    can_accept: bool = False


class ApplyReplyRequest(BaseModel):
    client_reply: str
    original_request: str = ""
    confirmed_requirements: list[dict[str, object]] = Field(default_factory=list)
    unclear_statements: list[dict[str, object]] = Field(default_factory=list)
    missing_information: list[dict[str, object]] = Field(default_factory=list)
    pending_decisions: list[dict[str, object]] = Field(default_factory=list)
    client_questions: list[dict[str, object]] = Field(default_factory=list)
    use_fallback: bool = False


class SlimReplyProposal(BaseModel):
    item_id: str
    proposed_status: ItemStatus
    reply_quote: str
    reason: str


class SlimReplyEvaluationOutput(BaseModel):
    proposals: list[SlimReplyProposal]


class ApplyReplyResponse(BaseModel):
    engine: Literal["gemini", "fallback"]
    model: str
    proposals: list[ReplyProposalItem]
    before_readiness: ReadinessSummary
    projected_after_readiness: ReadinessSummary
    fallback_reason: str = ""
