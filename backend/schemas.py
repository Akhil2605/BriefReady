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


class ConfirmedRequirement(BaseModel):
    id: str = Field(description="Short unique identifier such as req-1.")
    requirement: str = Field(description="Clear requirement directly supported by the client request.")
    evidence_quote: str = Field(
        description="Exact verbatim quotation copied from the original client request supporting this requirement."
    )
    explanation: str = Field(description="Concise explanation of what the client explicitly requested.")
    source_label: SourceLabel = Field(default="Client Provided")


class UnclearStatement(BaseModel):
    id: str = Field(description="Short unique identifier such as unc-1.")
    phrase: str = Field(description="Exact ambiguous word or phrase from the original request.")
    why_ambiguous: str = Field(description="Why this phrasing can be interpreted in multiple ways.")
    clarification_required: str = Field(description="Specific detail the client must define.")
    source_label: SourceLabel = Field(default="Client Provided")


class MissingInformation(BaseModel):
    id: str = Field(description="Short unique identifier such as mis-1.")
    topic: str = Field(description="Missing scope area relevant to this project type.")
    why_needed: str = Field(description="Why this detail is needed before work begins.")
    impact: PriorityLevel = Field(description="Critical, Important, or Optional.")
    source_label: SourceLabel = Field(default="AI Suggested")


class PendingDecision(BaseModel):
    id: str = Field(description="Short unique identifier such as dec-1.")
    decision: str = Field(description="Decision requiring client confirmation before implementation.")
    options_or_context: str = Field(description="Context or options to evaluate with the client.")
    owner: str = Field(description="Who must approve (e.g. Client, Client & Delivery Team).")
    source_label: SourceLabel = Field(default="Awaiting Confirmation")


class EvidenceItem(BaseModel):
    quote: str = Field(description="Exact substring in original_request.")
    start_index: int = Field(description="0-based start offset in original_request, or -1 if normalized match.")
    end_index: int = Field(description="0-based exclusive end offset in original_request, or -1.")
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


class GeminiExtractionOutput(BaseModel):
    """Compact schema passed to Gemini response_format (avoids Optional/anyOf bloat)."""

    project_type: str = Field(description="Detected project domain/category, e.g., Website Development.")
    confirmed_requirements: list[ConfirmedRequirement]
    unclear_statements: list[UnclearStatement]
    missing_information: list[MissingInformation]
    pending_decisions: list[PendingDecision]
    project_brief: ProjectBrief
    deliverables: list[DeliverableItem]
    client_questions: list[ClientQuestion]
    project_risks: list[ProjectRisk]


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
    metadata: AnalysisMetadata


class AnalyzeRequest(BaseModel):
    client_request: str
    use_web_research: bool = False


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
