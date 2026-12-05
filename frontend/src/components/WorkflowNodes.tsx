import { Handle, Position, type NodeProps, type Node } from "@xyflow/react";
import { Play, Flag, UserPlus } from "lucide-react";
import type { WorkflowNodeItem, WorkflowNodeStatus } from "../types/workflow";
import { StatusIcon, getStatusLabel } from "./StatusBadge";

export type FlowNodeData = WorkflowNodeItem & Record<string, unknown>;
export type BriefFlowNode = Node<FlowNodeData>;

const STATUS_STYLE: Record<
  WorkflowNodeStatus,
  { bg: string; ink: string; border: string; label: string; shortLabel: string; dashed: boolean }
> = {
  confirmed: {
    bg: "var(--color-confirmed-bg)",
    ink: "var(--color-confirmed-ink)",
    border: "var(--color-confirmed-border)",
    label: getStatusLabel("confirmed"),
    shortLabel: "Confirmed",
    dashed: false,
  },
  unclear: {
    bg: "var(--color-unclear-bg)",
    ink: "var(--color-unclear-ink)",
    border: "var(--color-unclear-border)",
    label: getStatusLabel("unclear"),
    shortLabel: "Unclear",
    dashed: true,
  },
  missing: {
    bg: "var(--color-missing-bg)",
    ink: "var(--color-missing-ink)",
    border: "var(--color-missing-border)",
    label: getStatusLabel("missing"),
    shortLabel: "Missing",
    dashed: true,
  },
  pending: {
    bg: "var(--color-pending-bg)",
    ink: "var(--color-pending-ink)",
    border: "var(--color-pending-border)",
    label: getStatusLabel("pending"),
    shortLabel: "Assumed",
    dashed: true,
  },
  assumed: {
    bg: "var(--color-pending-bg)",
    ink: "var(--color-pending-ink)",
    border: "var(--color-pending-border)",
    label: getStatusLabel("assumed"),
    shortLabel: "Assumed",
    dashed: true,
  },
  custom: {
    bg: "var(--lavender)",
    ink: "var(--primary-indigo)",
    border: "var(--electric-indigo)",
    label: getStatusLabel("custom"),
    shortLabel: "User added",
    dashed: false,
  },
};

function isUserNode(data: FlowNodeData): boolean {
  return data.source === "user" || Boolean(data.isCustom);
}

function MissingQuestionMarker() {
  return (
    <span
      className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-[10px] font-bold"
      style={{
        backgroundColor: "var(--color-missing-ink)",
        color: "var(--pure-white)",
      }}
      title="Missing information"
      aria-label="Missing information marker"
    >
      ?
    </span>
  );
}

function NodeStatusHeader({ data }: { data: FlowNodeData }) {
  const st = STATUS_STYLE[data.status] ?? STATUS_STYLE.assumed;
  const userAdded = isUserNode(data);

  return (
    <div className="flex flex-wrap items-center justify-between gap-1.5 mb-1">
      <span
        className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium"
        style={{
          backgroundColor: userAdded ? "var(--lavender)" : st.bg,
          color: userAdded ? "var(--primary-indigo)" : st.ink,
        }}
      >
        {userAdded ? (
          <UserPlus size={12} strokeWidth={1.75} className="shrink-0" aria-hidden="true" />
        ) : (
          <StatusIcon status={data.status} size={12} />
        )}
        <span>{userAdded ? "User added" : st.shortLabel}</span>
      </span>
      {data.status === "missing" && <MissingQuestionMarker />}
    </div>
  );
}

export function TerminalFlowNode({ data, selected }: NodeProps<BriefFlowNode>) {
  const isStart = data.type === "start";
  const st = STATUS_STYLE[data.status] ?? STATUS_STYLE.assumed;
  const userAdded = isUserNode(data);
  const borderStyle = st.dashed ? "dashed" : "solid";

  return (
    <div
      className={`br-wf-node br-wf-node-terminal ${selected ? "br-wf-node-selected" : ""}`}
      style={{
        borderColor: selected ? "var(--electric-indigo)" : st.border,
        borderStyle,
      }}
    >
      <Handle
        type="target"
        position={Position.Top}
        id="in"
        className="br-wf-handle"
      />
      <div className="flex items-center gap-2.5 min-w-0">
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
          <div className="flex items-center gap-1.5 mb-0.5">
            <span
              className="inline-flex items-center gap-1 text-[11px] font-medium"
              style={{ color: userAdded ? "var(--primary-indigo)" : st.ink }}
            >
              {userAdded ? (
                <UserPlus size={11} strokeWidth={1.75} className="shrink-0" aria-hidden="true" />
              ) : (
                <StatusIcon status={data.status} size={11} />
              )}
              <span>{userAdded ? "User added" : st.shortLabel}</span>
            </span>
            {data.status === "missing" && <MissingQuestionMarker />}
          </div>
          <p
            className="text-xs font-semibold leading-snug line-clamp-2 break-words"
            style={{ color: "var(--color-ink)" }}
          >
            {data.title}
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
  const st = STATUS_STYLE[data.status] ?? STATUS_STYLE.assumed;
  const borderStyle = st.dashed ? "dashed" : "solid";

  return (
    <div
      className={`br-wf-node br-wf-node-process ${selected ? "br-wf-node-selected" : ""}`}
      style={{
        borderColor: selected ? "var(--electric-indigo)" : st.border,
        borderStyle,
      }}
    >
      <Handle
        type="target"
        position={Position.Top}
        id="in"
        className="br-wf-handle"
      />
      <NodeStatusHeader data={data} />
      <p
        className="text-xs font-semibold leading-snug line-clamp-2 break-words min-w-0"
        style={{ color: "var(--color-ink)" }}
      >
        {data.title}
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
  const st = STATUS_STYLE[data.status] ?? STATUS_STYLE.assumed;
  const userAdded = isUserNode(data);

  return (
    <div className={`br-wf-node-decision ${selected ? "br-wf-node-selected" : ""}`}>
      <Handle
        type="target"
        position={Position.Top}
        id="in"
        className="br-wf-handle"
      />
      <svg
        viewBox="0 0 236 152"
        className="br-wf-diamond-svg"
        aria-hidden="true"
      >
        <polygon
          points="118,4 232,76 118,148 4,76"
          style={{
            fill: "var(--pure-white)",
            stroke: selected ? "var(--electric-indigo)" : st.border,
            strokeWidth: selected ? 2.5 : 1.85,
            strokeDasharray: st.dashed ? "6 4" : undefined,
          }}
        />
      </svg>
      <div className="br-wf-diamond-content">
        <div className="flex items-center justify-center gap-1 mb-1">
          <span
            className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-medium"
            style={{
              backgroundColor: userAdded ? "var(--lavender)" : st.bg,
              color: userAdded ? "var(--primary-indigo)" : st.ink,
            }}
          >
            {userAdded ? (
              <UserPlus size={11} strokeWidth={1.75} className="shrink-0" aria-hidden="true" />
            ) : (
              <StatusIcon status={data.status} size={11} />
            )}
            <span>{userAdded ? "User added" : st.shortLabel}</span>
          </span>
          {data.status === "missing" && <MissingQuestionMarker />}
        </div>
        <p
          className="text-xs font-semibold leading-tight text-center line-clamp-2 break-words px-5"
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
