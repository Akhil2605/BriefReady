export type WorkflowCategoryId =
  | "project_lifecycle"
  | "user_journey"
  | "business_process"
  | "development"
  | "decision";

export type WorkflowNodeType = "start" | "process" | "decision" | "end";

export type WorkflowNodeSource = "ai" | "fallback" | "user";

export type WorkflowNodeStatus =
  | "confirmed"
  | "unclear"
  | "missing"
  | "pending"
  | "assumed"
  | "custom";

export type WorkflowEdgeBranch = "default" | "yes" | "no";

export interface WorkflowDecisionBranch {
  condition: string;
  yes_target: string;
  no_target: string;
}

export interface WorkflowPosition {
  x: number;
  y: number;
}

export interface WorkflowNodeItem {
  id: string;
  type: WorkflowNodeType;
  title: string;
  description: string;
  status: WorkflowNodeStatus;
  source?: WorkflowNodeSource;
  requirement_refs: string[];
  evidence_refs: string[];
  dependencies: string[];
  decision_branch?: WorkflowDecisionBranch | null;
  position?: WorkflowPosition;
  userEdited?: boolean;
  isCustom?: boolean;
}

export interface WorkflowEdgeItem {
  id: string;
  source: string;
  target: string;
  label: string;
  branch: WorkflowEdgeBranch;
  userEdited?: boolean;
}

export interface WorkflowDecisionSummary {
  node_id: string;
  question: string;
  yes_label: string;
  no_label: string;
}

export interface WorkflowDefinition {
  category: WorkflowCategoryId;
  title: string;
  description: string;
  nodes: WorkflowNodeItem[];
  edges: WorkflowEdgeItem[];
  decision_branches: WorkflowDecisionSummary[];
}

export interface WorkflowCategoryAvailability {
  category: WorkflowCategoryId;
  label: string;
  supported: boolean;
  reason: string;
}

export interface WorkflowGenerationResponse {
  workflows: WorkflowDefinition[];
  categories: WorkflowCategoryAvailability[];
  engine: "gemini" | "fallback";
  model: string;
  generated_at: string;
  validation_notes: string[];
}

export interface StoredWorkflowBundle {
  cacheKey: string;
  savedAt: string;
  engine: "gemini" | "fallback";
  model: string;
  workflows: WorkflowDefinition[];
  categories: WorkflowCategoryAvailability[];
  validation_notes: string[];
}
