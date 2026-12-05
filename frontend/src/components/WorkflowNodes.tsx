import { Handle, Position, type NodeProps, type Node } from "@xyflow/react";
import { AlertCircle, CheckCircle2, HelpCircle, Pencil, Play, Flag } from "lucide-react";
import type { WorkflowNodeItem, WorkflowNodeStatus } from "../types/workflow";

export type FlowNodeData = WorkflowNodeItem & Record<string, unknown>;
export type BriefFlowNode = Node<FlowNodeData>;

const STATUS_STYLE: Record<
  WorkflowNodeStatus,
  { bg: string; ink: string; border: string; label: string }
> = {
  confirmed: {
    bg: "var(--color-confirmed-bg)",
    ink: "var(--color-confirmed-ink)",
    border: "var(--color-confirmed-border)",
    label: "Confirmed",
  },
  unclear: {
    bg: "var(--color-unclear-bg)",
    ink: "var(--color-unclear-ink)",
    border: "var(--color-unclear-border)",
    label: "Unclear",
  },
  missing: {
    bg: "var(--color-missing-bg)",
    ink: "var(--color-missing-ink)",
    border: "var(--color-missing-border)",
    label: "Missing",
  },
  pending: {
    bg: "var(--color-pending-bg)",
    ink: "var(--color-pending-ink)",
    border: "var(--color-pending-border)",
    label: "Pending",
  },
  custom: {
    bg: "var(--lavender)",
    ink: "var(--primary-indigo)",
    border: "var(--electric-indigo)",
    label: "Edited",
  },
};

function StatusIcon({ status }: { status: WorkflowNodeStatus }) {
  if (status === "confirmed") {
    return <CheckCircle2 size={12} strokeWidth={1.75} aria-hidden="true" />;
  }
  if (status === "unclear" || status === "pending") {
    return <HelpCircle size={12} strokeWidth={1.75} aria-hidden="true" />;
  }
  if (status === "custom") {
    return <Pencil size={12} strokeWidth={1.75} aria-hidden="true" />;
  }
  return <AlertCircle size={12} strokeWidth={1.75} aria-hidden="true" />;
}

export function TerminalFlowNode({ data, selected }: NodeProps<BriefFlowNode>) {
  const isStart = data.type === "start";
  const st = STATUS_STYLE[data.status] ?? STATUS_STYLE.pending;

  return (
    <div
      className={`br-wf-node br-wf-node-terminal ${selected ? "br-wf-node-selected" : ""}`}
      style={{
        borderColor: selected ? "var(--electric-indigo)" : "var(--royal-indigo)",
      }}
    >
      <Handle
        type="target"
        position={Position.Top}
        id="in"
        className="br-wf-handle"
      />
      <div className="flex items-center gap-2">
        <span
          className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full"
          style={{
            backgroundColor: "var(--lavender)",
            color: "var(--primary-indigo)",
          }}
        >
          {isStart ? (
            <Play size={12} strokeWidth={2} aria-hidden="true" />
          ) : (
            <Flag size={12} strokeWidth={2} aria-hidden="true" />
          )}
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-xs font-semibold truncate" style={{ color: "var(--color-ink)" }}>
            {data.title}
          </p>
          <p className="text-[11px] truncate" style={{ color: st.ink }}>
            {st.label}
          </p>
        </div>
      </div>
      <Handle
        type="source"
        position={Position.Bottom}
        id="out"
        className="br-wf-handle"
      />
    </div>
  );
}

export function ProcessFlowNode({ data, selected }: NodeProps<BriefFlowNode>) {
  const st = STATUS_STYLE[data.status] ?? STATUS_STYLE.pending;

  return (
    <div
      className={`br-wf-node br-wf-node-process ${selected ? "br-wf-node-selected" : ""}`}
      style={{
        borderColor: selected ? "var(--electric-indigo)" : st.border,
      }}
    >
      <Handle
        type="target"
        position={Position.Top}
        id="in"
        className="br-wf-handle"
      />
      <div className="flex items-center justify-between gap-2 mb-1.5">
        <span
          className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium"
          style={{
            backgroundColor: st.bg,
            color: st.ink,
          }}
        >
          <StatusIcon status={data.status} />
          <span>{st.label}</span>
        </span>
        {data.evidence_refs.length > 0 && (
          <span className="text-[11px] font-medium" style={{ color: "var(--royal-indigo)" }}>
            Evidenced
          </span>
        )}
      </div>
      <p
        className="text-xs font-semibold leading-snug line-clamp-2"
        style={{ color: "var(--color-ink)" }}
      >
        {data.title}
      </p>
      <p
        className="text-[11px] leading-snug mt-1 line-clamp-2"
        style={{ color: "var(--color-ink-muted)" }}
      >
        {data.description}
      </p>
      <Handle
        type="source"
        position={Position.Bottom}
        id="out"
        className="br-wf-handle"
      />
    </div>
  );
}

export function DecisionFlowNode({ data, selected }: NodeProps<BriefFlowNode>) {
  const st = STATUS_STYLE[data.status] ?? STATUS_STYLE.pending;

  return (
    <div className={`br-wf-node-decision ${selected ? "br-wf-node-selected" : ""}`}>
      <Handle
        type="target"
        position={Position.Top}
        id="in"
        className="br-wf-handle"
      />
      <svg
        viewBox="0 0 224 148"
        className="br-wf-diamond-svg"
        aria-hidden="true"
      >
        <polygon
          points="112,4 220,74 112,144 4,74"
          style={{
            fill: "var(--pure-white)",
            stroke: selected ? "var(--electric-indigo)" : "var(--soft-violet)",
            strokeWidth: selected ? 2.5 : 1.75,
          }}
        />
      </svg>
      <div className="br-wf-diamond-content">
        <span
          className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-medium mb-1"
          style={{ backgroundColor: st.bg, color: st.ink }}
        >
          <StatusIcon status={data.status} />
          <span>{st.label}</span>
        </span>
        <p
          className="text-xs font-semibold leading-tight text-center line-clamp-2 px-4"
          style={{ color: "var(--color-ink)" }}
        >
          {data.title}
        </p>
      </div>
      <Handle
        type="source"
        position={Position.Bottom}
        id="yes"
        className="br-wf-handle"
        style={{ backgroundColor: "var(--color-confirmed-ink)" }}
      />
      <Handle
        type="source"
        position={Position.Right}
        id="no"
        className="br-wf-handle"
        style={{ backgroundColor: "var(--color-unclear-ink)" }}
      />
    </div>
  );
}

export const WORKFLOW_NODE_TYPES = {
  start: TerminalFlowNode,
  end: TerminalFlowNode,
  process: ProcessFlowNode,
  decision: DecisionFlowNode,
};
