export type SourceLabel =
  | "Client Provided"
  | "AI Suggested"
  | "External Reference"
  | "Awaiting Confirmation";

export type PriorityLevel = "Critical" | "Important" | "Optional";
export type SeverityLevel = "High" | "Medium" | "Low";
export type ItemStatus = "confirmed" | "unclear" | "missing" | "assumed";

export interface ConfirmedRequirement {
  id: string;
  requirement: string;
  evidence_quote: string;
  explanation: string;
  source_label: SourceLabel;
  status?: ItemStatus;
  start_offset?: number | null;
  end_offset?: number | null;
  evidence_verified?: boolean;
}

export interface UnclearStatement {
  id: string;
  phrase: string;
  why_ambiguous: string;
  clarification_required: string;
  source_label: SourceLabel;
  status?: ItemStatus;
  start_offset?: number | null;
  end_offset?: number | null;
  evidence_verified?: boolean;
}

export interface MissingInformation {
  id: string;
  topic: string;
  why_needed: string;
  impact: PriorityLevel;
  source_label: SourceLabel;
  status?: ItemStatus;
}

export interface PendingDecision {
  id: string;
  decision: string;
  options_or_context: string;
  owner: string;
  source_label: SourceLabel;
  status?: ItemStatus;
  evidence_quote?: string;
  start_offset?: number | null;
  end_offset?: number | null;
  evidence_verified?: boolean;
}

export interface EvidenceItem {
  quote: string;
  start_index: number;
  end_index: number;
  start_offset?: number;
  end_offset?: number;
  evidence_verified?: boolean;
  supports_category: "confirmed_requirement" | "unclear_statement";
  item_id: string;
}

export interface ProjectBrief {
  project_title: string;
  project_overview: string;
  project_objective: string;
  target_audience: string;
  confirmed_requirements: string;
  required_pages_or_modules: string;
  feature_requirements: string;
  technical_requirements: string;
  deliverables: string;
  timeline: string;
  constraints_and_dependencies: string;
  acceptance_criteria: string;
  pending_decisions: string;
  unresolved_fields: string[];
}

export type BriefSectionKey = Exclude<keyof ProjectBrief, "unresolved_fields">;

export interface DeliverableItem {
  id: string;
  title: string;
  description: string;
  completed: boolean;
  source_label: SourceLabel;
}

export interface ClientQuestion {
  id: string;
  question: string;
  priority: PriorityLevel;
  addresses: string;
  source_label: SourceLabel;
  linked_item_id?: string | null;
}

export interface ReadinessSummary {
  score: number;
  band: "Not ready" | "Needs clarification" | "Ready to plan";
  confirmed_count: number;
  total_count: number;
  confirmed_weight: number;
  total_weight: number;
  label: string;
}

export interface ReplyProposalItem {
  item_id: string;
  category: "unclear" | "missing" | "assumed";
  item_label: string;
  old_status: ItemStatus;
  new_status: ItemStatus;
  reply_quote: string;
  quote_verified: boolean;
  start_offset: number | null;
  end_offset: number | null;
  reason: string;
  can_accept: boolean;
}

export interface ApplyReplyResponse {
  engine: "gemini" | "fallback";
  model: string;
  proposals: ReplyProposalItem[];
  before_readiness: ReadinessSummary;
  projected_after_readiness: ReadinessSummary;
  fallback_reason: string;
}

export interface ProjectRisk {
  id: string;
  risk: string;
  reason: string;
  mitigation: string;
  severity: SeverityLevel;
  source_label: SourceLabel;
}

export interface ExternalReference {
  title: string;
  url: string;
  cited_text: string;
  retrieved_at: string;
  source_label: SourceLabel;
}

export interface AnalysisMetadata {
  engine: "gemini" | "fallback";
  model: string;
  web_research_used: boolean;
  web_research_available: boolean;
  validation_notes: string[];
  analyzed_at: string;
  fallback_reason: string;
}

export interface AnalysisResult {
  project_type: string;
  original_request: string;
  confirmed_requirements: ConfirmedRequirement[];
  unclear_statements: UnclearStatement[];
  missing_information: MissingInformation[];
  pending_decisions: PendingDecision[];
  evidence: EvidenceItem[];
  project_brief: ProjectBrief;
  deliverables: DeliverableItem[];
  client_questions: ClientQuestion[];
  project_risks: ProjectRisk[];
  external_references: ExternalReference[];
  readiness?: ReadinessSummary | null;
  metadata: AnalysisMetadata;
}

export interface HealthStatus {
  status: string;
  service: string;
  ai_configured: boolean;
  model: string;
  thinking_level: string;
  web_research_available: boolean;
  environment: string;
  storage_mode: string;
}

export interface RegenerateSectionResponse {
  section_key: BriefSectionKey;
  content: string;
  is_unresolved: boolean;
  engine: "gemini" | "fallback";
  fallback_reason: string;
}
