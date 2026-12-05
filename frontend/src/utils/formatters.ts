import type {
  AnalysisResult,
  BriefSectionKey,
  ClientQuestion,
  DeliverableItem,
  ProjectBrief,
} from "../types/brief";

export const BRIEF_SECTION_META: Array<{
  key: BriefSectionKey;
  number: number;
  label: string;
  helper: string;
}> = [
  {
    key: "project_title",
    number: 1,
    label: "Project title",
    helper: "Concise working title reflecting the client request.",
  },
  {
    key: "project_overview",
    number: 2,
    label: "Project overview",
    helper: "Factual summary strictly bounded to stated scope.",
  },
  {
    key: "project_objective",
    number: 3,
    label: "Project objective",
    helper: "Stated business or user outcome.",
  },
  {
    key: "target_audience",
    number: 4,
    label: "Target audience",
    helper: "Intended end users or customer segments.",
  },
  {
    key: "confirmed_requirements",
    number: 5,
    label: "Confirmed requirements",
    helper: "Only requirements supported by verbatim evidence.",
  },
  {
    key: "required_pages_or_modules",
    number: 6,
    label: "Required pages or modules",
    helper: "Explicitly named screens, pages, or system modules.",
  },
  {
    key: "feature_requirements",
    number: 7,
    label: "Feature requirements",
    helper: "Explicit functional behaviors requested by the client.",
  },
  {
    key: "technical_requirements",
    number: 8,
    label: "Technical requirements",
    helper: "Platform, hosting, or integration constraints stated.",
  },
  {
    key: "deliverables",
    number: 9,
    label: "Deliverables",
    helper: "Proposed deliverables awaiting final sign-off.",
  },
  {
    key: "timeline",
    number: 10,
    label: "Timeline",
    helper: "Explicit target date or duration from the request.",
  },
  {
    key: "constraints_and_dependencies",
    number: 11,
    label: "Constraints and dependencies",
    helper: "Budget, content ownership, or third-party dependencies.",
  },
  {
    key: "acceptance_criteria",
    number: 12,
    label: "Acceptance criteria",
    helper: "How finished deliverables will be verified.",
  },
  {
    key: "pending_decisions",
    number: 13,
    label: "Pending decisions",
    helper: "Choices awaiting client approval before work starts.",
  },
];

export function formatBriefSectionText(label: string, content: string): string {
  return `## ${label}\n${content.trim() || "Not specified"}`;
}

export function formatCompleteBrief(
  analysis: AnalysisResult,
  brief: ProjectBrief,
  deliverables: DeliverableItem[],
  questions: ClientQuestion[]
): string {
  const lines: string[] = [
    `# ${brief.project_title || "Project Brief Review"}`,
    `Project Type: ${analysis.project_type}`,
    "",
    "## Original Client Request",
    analysis.original_request,
    "",
  ];

  for (const meta of BRIEF_SECTION_META) {
    if (meta.key === "project_title") continue;
    lines.push(formatBriefSectionText(meta.label, brief[meta.key]));
    lines.push("");
  }

  lines.push("## Deliverables Checklist");
  if (deliverables.length === 0) {
    lines.push("No deliverables listed.");
  } else {
    for (const d of deliverables) {
      const box = d.completed ? "[x]" : "[ ]";
      lines.push(`- ${box} ${d.title}${d.description ? ` — ${d.description}` : ""}`);
    }
  }
  lines.push("");

  lines.push("## Client Clarification Questions");
  if (questions.length === 0) {
    lines.push("No open questions.");
  } else {
    for (const q of questions) {
      lines.push(`- [${q.priority}] ${q.question} (Addresses: ${q.addresses})`);
    }
  }

  return lines.join("\n").trim();
}

export function formatDeliverablesChecklist(deliverables: DeliverableItem[]): string {
  if (deliverables.length === 0) return "No deliverables listed.";
  const completedCount = deliverables.filter((d) => d.completed).length;
  const header = `Deliverables Checklist (${completedCount}/${deliverables.length} completed)`;
  const items = deliverables.map(
    (d) => `- [${d.completed ? "x" : " "}] ${d.title}${d.description ? ` — ${d.description}` : ""}`
  );
  return [header, ...items].join("\n");
}

export function formatClientQuestions(questions: ClientQuestion[]): string {
  if (questions.length === 0) return "No clarification questions.";
  const groups: Array<"Critical" | "Important" | "Optional"> = [
    "Critical",
    "Important",
    "Optional",
  ];
  const lines: string[] = ["Client Clarification Questions", ""];
  for (const priority of groups) {
    const matched = questions.filter((q) => q.priority === priority);
    if (matched.length === 0) continue;
    lines.push(`${priority}:`);
    matched.forEach((q, idx) => {
      lines.push(`${idx + 1}. ${q.question}`);
    });
    lines.push("");
  }
  return lines.join("\n").trim();
}

export function formatAnalysisFindings(analysis: AnalysisResult): string {
  const lines: string[] = [
    `Analysis Summary (${analysis.project_type})`,
    "",
    "Confirmed Requirements (Client Provided):",
  ];
  if (analysis.confirmed_requirements.length === 0) {
    lines.push("- None explicitly confirmed");
  } else {
    for (const item of analysis.confirmed_requirements) {
      lines.push(`- ${item.requirement} (Evidence: "${item.evidence_quote}")`);
    }
  }

  lines.push("", "Unclear Statements:");
  if (analysis.unclear_statements.length === 0) {
    lines.push("- None flagged");
  } else {
    for (const u of analysis.unclear_statements) {
      lines.push(`- "${u.phrase}": ${u.clarification_required}`);
    }
  }

  lines.push("", "Missing Information:");
  if (analysis.missing_information.length === 0) {
    lines.push("- None flagged");
  } else {
    for (const m of analysis.missing_information) {
      lines.push(`- [${m.impact}] ${m.topic}: ${m.why_needed}`);
    }
  }

  lines.push("", "Decisions Pending Approval:");
  if (analysis.pending_decisions.length === 0) {
    lines.push("- None flagged");
  } else {
    for (const d of analysis.pending_decisions) {
      lines.push(`- ${d.decision} (Owner: ${d.owner})`);
    }
  }

  return lines.join("\n").trim();
}
