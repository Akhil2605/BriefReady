import {
  AlertTriangle,
  CheckCircle2,
  GitPullRequestDraft,
  HelpCircle,
  Pencil,
} from "lucide-react";

export type DisplayStatus =
  | "confirmed"
  | "unclear"
  | "missing"
  | "assumed"
  | "pending"
  | "custom";

interface StatusBadgeProps {
  status: DisplayStatus;
  compact?: boolean;
}

const STATUS_META: Record<
  DisplayStatus,
  { label: string; shortLabel: string; tagClass: string }
> = {
  confirmed: {
    label: "Confirmed (Client Provided)",
    shortLabel: "Confirmed",
    tagClass: "br-tag-confirmed",
  },
  unclear: {
    label: "Unclear",
    shortLabel: "Unclear",
    tagClass: "br-tag-unclear",
  },
  missing: {
    label: "Missing",
    shortLabel: "Missing",
    tagClass: "br-tag-missing",
  },
  assumed: {
    label: "Assumed (AI Suggested)",
    shortLabel: "Assumed",
    tagClass: "br-tag-pending",
  },
  pending: {
    label: "Assumed (AI Suggested)",
    shortLabel: "Assumed",
    tagClass: "br-tag-pending",
  },
  custom: {
    label: "Edited",
    shortLabel: "Edited",
    tagClass: "br-tag-pending",
  },
};

export function getStatusLabel(status: DisplayStatus): string {
  return STATUS_META[status]?.label ?? "Assumed (AI Suggested)";
}

export function StatusIcon({
  status,
  size = 13,
}: {
  status: DisplayStatus;
  size?: number;
}) {
  if (status === "confirmed") {
    return <CheckCircle2 size={size} strokeWidth={1.75} className="shrink-0" aria-hidden="true" />;
  }
  if (status === "unclear") {
    return <HelpCircle size={size} strokeWidth={1.75} className="shrink-0" aria-hidden="true" />;
  }
  if (status === "missing") {
    return <AlertTriangle size={size} strokeWidth={1.75} className="shrink-0" aria-hidden="true" />;
  }
  if (status === "custom") {
    return <Pencil size={size} strokeWidth={1.75} className="shrink-0" aria-hidden="true" />;
  }
  return <GitPullRequestDraft size={size} strokeWidth={1.75} className="shrink-0" aria-hidden="true" />;
}

export function StatusBadge({ status, compact = false }: StatusBadgeProps) {
  const meta = STATUS_META[status] ?? STATUS_META.assumed;
  return (
    <span className={`br-tag br-status-tag ${meta.tagClass}`}>
      <StatusIcon status={status} />
      <span>{compact ? meta.shortLabel : meta.label}</span>
    </span>
  );
}
