import type {
  AnalysisResult,
  ApplyReplyResponse,
  ClientQuestion,
  DeliverableItem,
  ProjectBrief,
  ReadinessSummary,
} from "../types/brief";

export type StageHealthStatus =
  | "Not Started"
  | "In Progress"
  | "Awaiting Information"
  | "Completed"
  | "Needs Attention";

export type WorkflowStageId =
  | "submit"
  | "understand"
  | "review"
  | "clarify"
  | "refine"
  | "brief"
  | "share";

export interface BriefOutputSectionItem {
  label: string;
  value: string;
  isPending: boolean;
}

export interface WorkflowStageState {
  id: WorkflowStageId;
  number: number;
  title: string;
  status: StageHealthStatus;
  summaryNote: string;
  actionLabel: string;
}

export interface DerivedJourneyState {
  stages: Record<WorkflowStageId, WorkflowStageState>;
  confirmedCount: number;
  unclearCount: number;
  missingCount: number;
  pendingCount: number;
  riskCount: number;
  openQuestionsCount: number;
  openGapsCount: number;
  hasUnclearLoop: boolean;
  readinessScore: number | null;
  readinessBand: ReadinessSummary["band"] | null;
  briefSections: BriefOutputSectionItem[];
}

function buildUserStoriesText(
  analysis: AnalysisResult | null,
  brief: ProjectBrief | null
): { value: string; isPending: boolean } {
  if (!analysis || !brief) {
    return { value: "Pending project analysis", isPending: true };
  }
  const roleMatches = analysis.confirmed_requirements.filter((req) =>
    /\b(user|customer|buyer|shopper|client|patient|doctor|student|teacher|admin|staff|visitor|member)\b/i.test(
      `${req.requirement} ${req.evidence_quote}`
    )
  );
  if (roleMatches.length === 0) {
    return {
      value: "Pending (user roles and workflows require confirmation)",
      isPending: true,
    };
  }
  return {
    value: roleMatches
      .slice(0, 3)
      .map((r) => `As an intended user, I can ${r.requirement.charAt(0).toLowerCase()}${r.requirement.slice(1)}`)
      .join(" | "),
    isPending: analysis.unclear_statements.length > 0 || analysis.missing_information.length > 0,
  };
}

function normalizeBriefValue(
  rawValue: string | undefined,
  unresolvedList: string[] | undefined,
  fieldKey: string
): { value: string; isPending: boolean } {
  const val = rawValue?.trim() ?? "";
  if (!val || val.toLowerCase() === "not specified" || unresolvedList?.includes(fieldKey)) {
    return {
      value: val || "Not specified",
      isPending: true,
    };
  }
  return { value: val, isPending: false };
}

export interface DeriveJourneyInput {
  requestText: string;
  isAnalyzing: boolean;
  analysis: AnalysisResult | null;
  brief: ProjectBrief | null;
  deliverables: DeliverableItem[];
  questions: ClientQuestion[];
  replyText: string;
  replyEvaluation: ApplyReplyResponse | null;
  acceptedReplyCount: number;
  readiness: ReadinessSummary | null;
  handoffCompleted: boolean;
}

/** Compute real, plain-English workflow stage statuses strictly from live session facts. */
export function deriveWorkflowStageStates(input: DeriveJourneyInput): DerivedJourneyState {
  const {
    requestText,
    isAnalyzing,
    analysis,
    brief,
    deliverables,
    questions,
    replyText,
    replyEvaluation,
    acceptedReplyCount,
    readiness,
    handoffCompleted,
  } = input;

  const hasAnalysis = Boolean(analysis && brief);
  const confirmedCount = analysis?.confirmed_requirements.length ?? 0;
  const unclearCount = analysis?.unclear_statements.length ?? 0;
  const missingCount = analysis?.missing_information.length ?? 0;
  const pendingCount = analysis?.pending_decisions.length ?? 0;
  const riskCount = analysis?.project_risks.length ?? 0;
  const openGapsCount = unclearCount + missingCount + pendingCount;
  const openQuestionsCount = questions.length;
  const hasUnclearReplyProposal = Boolean(
    replyEvaluation?.proposals.some((p) => !p.can_accept && p.new_status === "unclear")
  );

  // Stage 1: Submit Your Project Idea
  const s1Status: StageHealthStatus = hasAnalysis ? "Completed" : "In Progress";

  // Stage 2: Understand Your Requirements
  const s2Status: StageHealthStatus = isAnalyzing
    ? "In Progress"
    : hasAnalysis
      ? "Completed"
      : "Not Started";

  // Stage 3: Review Your Requirements
  const s3Status: StageHealthStatus = !hasAnalysis
    ? "Not Started"
    : "Completed";

  // Stage 4: Answer Clarification Questions
  let s4Status: StageHealthStatus = "Not Started";
  if (hasAnalysis) {
    if (openGapsCount === 0 && openQuestionsCount === 0) {
      s4Status = "Completed";
    } else if (hasUnclearReplyProposal) {
      s4Status = "Needs Attention";
    } else if (replyEvaluation && replyEvaluation.proposals.some((p) => p.can_accept)) {
      s4Status = "In Progress";
    } else {
      s4Status = "Awaiting Information";
    }
  }

  // Stage 5: Refine Your Project Plan
  let s5Status: StageHealthStatus = "Not Started";
  if (hasAnalysis) {
    if (acceptedReplyCount > 0 && openGapsCount === 0) {
      s5Status = "Completed";
    } else if (
      acceptedReplyCount > 0 ||
      replyEvaluation !== null ||
      replyText.trim().length > 0
    ) {
      s5Status = "In Progress";
    } else {
      s5Status = "Awaiting Information";
    }
  }

  // Stage 6: Get Your Development-Ready Project Brief
  let s6Status: StageHealthStatus = "Not Started";
  if (hasAnalysis && brief) {
    if (brief.unresolved_fields.length === 0 && (openGapsCount === 0 || acceptedReplyCount > 0)) {
      s6Status = "Completed";
    } else if (brief.unresolved_fields.length > 0) {
      s6Status = "Needs Attention";
    } else {
      s6Status = "In Progress";
    }
  }

  // Stage 7: Share With Your Development Team
  let s7Status: StageHealthStatus = "Not Started";
  if (hasAnalysis && brief) {
    if (handoffCompleted) {
      s7Status = "Completed";
    } else if (brief.unresolved_fields.length === 0 || acceptedReplyCount > 0) {
      s7Status = "In Progress";
    } else {
      s7Status = "Awaiting Information";
    }
  }

  const unresolved = brief?.unresolved_fields ?? [];
  const overviewField = normalizeBriefValue(brief?.project_overview, unresolved, "project_overview");
  const objectiveField = normalizeBriefValue(brief?.project_objective, unresolved, "project_objective");
  const funcReqField = normalizeBriefValue(
    brief?.confirmed_requirements || brief?.feature_requirements,
    unresolved,
    "confirmed_requirements"
  );
  const nonFuncField = normalizeBriefValue(
    brief?.technical_requirements,
    unresolved,
    "technical_requirements"
  );
  const modulesField = normalizeBriefValue(
    brief?.required_pages_or_modules,
    unresolved,
    "required_pages_or_modules"
  );
  const storiesField = buildUserStoriesText(analysis, brief);
  const acceptField = normalizeBriefValue(
    brief?.acceptance_criteria,
    unresolved,
    "acceptance_criteria"
  );
  const scopeField = normalizeBriefValue(
    brief?.constraints_and_dependencies,
    unresolved,
    "constraints_and_dependencies"
  );
  const timelineDelivText = brief
    ? `${brief.timeline} | ${
        deliverables.length > 0
          ? deliverables.map((d) => d.title).slice(0, 3).join(", ")
          : brief.deliverables
      }`
    : "Not specified";
  const timelineDelivPending =
    !brief ||
    unresolved.includes("timeline") ||
    brief.timeline.trim().toLowerCase() === "not specified";
  const pendingDecField = normalizeBriefValue(
    analysis && analysis.pending_decisions.length > 0
      ? analysis.pending_decisions.map((p) => p.decision).slice(0, 3).join("; ")
      : brief?.pending_decisions,
    unresolved,
    "pending_decisions"
  );

  const briefSections: BriefOutputSectionItem[] = hasAnalysis
    ? [
        { label: "Project overview", value: overviewField.value, isPending: overviewField.isPending },
        { label: "Project objectives", value: objectiveField.value, isPending: objectiveField.isPending },
        { label: "Functional requirements", value: funcReqField.value, isPending: funcReqField.isPending },
        {
          label: "Non-functional requirements",
          value: nonFuncField.isPending
            ? `${nonFuncField.value} (Pending performance, security, and quality targets)`
            : nonFuncField.value,
          isPending: nonFuncField.isPending,
        },
        { label: "Features and modules", value: modulesField.value, isPending: modulesField.isPending },
        { label: "User stories", value: storiesField.value, isPending: storiesField.isPending },
        { label: "Acceptance criteria", value: acceptField.value, isPending: acceptField.isPending },
        { label: "Project scope and constraints", value: scopeField.value, isPending: scopeField.isPending },
        {
          label: "Timeline and deliverables",
          value: timelineDelivText,
          isPending: timelineDelivPending,
        },
        { label: "Pending decisions", value: pendingDecField.value, isPending: pendingDecField.isPending },
      ]
    : [
        { label: "Project overview", value: "Awaiting project description", isPending: true },
        { label: "Project objectives", value: "Awaiting project description", isPending: true },
        { label: "Functional requirements", value: "Awaiting project description", isPending: true },
        { label: "Non-functional requirements", value: "Awaiting project description", isPending: true },
        { label: "Features and modules", value: "Awaiting project description", isPending: true },
        { label: "User stories", value: "Awaiting project description", isPending: true },
        { label: "Acceptance criteria", value: "Awaiting project description", isPending: true },
        { label: "Project scope and constraints", value: "Awaiting project description", isPending: true },
        { label: "Timeline and deliverables", value: "Awaiting project description", isPending: true },
        { label: "Pending decisions", value: "Awaiting project description", isPending: true },
      ];

  const stages: Record<WorkflowStageId, WorkflowStageState> = {
    submit: {
      id: "submit",
      number: 1,
      title: "Submit Your Project Idea",
      status: s1Status,
      summaryNote: hasAnalysis
        ? "Original request saved verbatim for reference."
        : requestText.trim().length > 0
          ? `${requestText.trim().length} characters entered: click Analyze Request to continue.`
          : "Paste or describe your project idea to begin review.",
      actionLabel: hasAnalysis ? "View Original Request" : "Open Request Input",
    },
    understand: {
      id: "understand",
      number: 2,
      title: "Understand Your Requirements",
      status: s2Status,
      summaryNote: hasAnalysis
        ? `${confirmedCount} confirmed, ${unclearCount + missingCount} open gaps, and ${riskCount} risks identified.`
        : isAnalyzing
          ? "Reviewing your project description now…"
          : "Waiting for a submitted project description.",
      actionLabel: hasAnalysis ? "Open Detailed Findings" : "Go to Request Box",
    },
    review: {
      id: "review",
      number: 3,
      title: "Review Your Requirements",
      status: s3Status,
      summaryNote: hasAnalysis
        ? `Separated into ${confirmedCount} Confirmed, ${unclearCount} Unclear, and ${missingCount} Missing items.`
        : "Status breakdown appears once review finishes.",
      actionLabel: hasAnalysis ? "Review Categorized Items" : "Go to Request Box",
    },
    clarify: {
      id: "clarify",
      number: 4,
      title: "Answer Clarification Questions",
      status: s4Status,
      summaryNote: hasAnalysis
        ? openQuestionsCount > 0
          ? `${openQuestionsCount} prioritized questions ready for client answers.`
          : "No open questions remaining."
        : "Questions generate after initial requirement review.",
      actionLabel: hasAnalysis ? "Open Clarification Questions" : "Go to Request Box",
    },
    refine: {
      id: "refine",
      number: 5,
      title: "Refine Your Project Plan",
      status: s5Status,
      summaryNote: hasAnalysis
        ? acceptedReplyCount > 0
          ? `${acceptedReplyCount} answer update(s) applied: readiness is ${readiness?.score ?? 0}%.`
          : "Paste client replies to update requirements and recalculate readiness."
        : "Available once clarification answers are reviewed.",
      actionLabel: hasAnalysis ? "Refine With Client Reply" : "Go to Request Box",
    },
    brief: {
      id: "brief",
      number: 6,
      title: "Get Your Development-Ready Project Brief",
      status: s6Status,
      summaryNote: hasAnalysis && brief
        ? brief.unresolved_fields.length > 0
          ? `${brief.unresolved_fields.length} section(s) still marked Pending / Not specified.`
          : "All specification sections confirmed and ready."
        : "Generated once requirements review completes.",
      actionLabel: hasAnalysis ? "Open Editable Project Brief" : "Go to Request Box",
    },
    share: {
      id: "share",
      number: 7,
      title: "Share With Your Development Team",
      status: s7Status,
      summaryNote: handoffCompleted
        ? "Specification exported or copied for developer handoff."
        : hasAnalysis
          ? "Download PDF or Word (.docx), or copy a structured handoff."
          : "Available once the project brief is generated.",
      actionLabel: hasAnalysis ? "Download or Share Brief" : "Go to Request Box",
    },
  };

  return {
    stages,
    confirmedCount,
    unclearCount,
    missingCount,
    pendingCount,
    riskCount,
    openQuestionsCount,
    openGapsCount,
    hasUnclearLoop: hasAnalysis && openGapsCount > 0,
    readinessScore: readiness?.score ?? null,
    readinessBand: readiness?.band ?? null,
    briefSections,
  };
}
