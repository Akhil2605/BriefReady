import { useId } from "react";
import {
  AlertCircle,
  ArrowRight,
  Check,
  CheckCheck,
  Loader2,
  MessageSquareReply,
  ShieldCheck,
} from "lucide-react";
import type {
  ApplyReplyResponse,
  ReadinessSummary,
  ReplyProposalItem,
} from "../types/brief";
import { StatusBadge } from "./StatusBadge";

interface ClientReplyPanelProps {
  replyText: string;
  onChangeReplyText: (text: string) => void;
  isApplying: boolean;
  errorMessage: string | null;
  errorFallbackAvailable: boolean;
  evaluation: ApplyReplyResponse | null;
  acceptedIds: Set<string>;
  currentReadiness: ReadinessSummary;
  onApplyReply: (useFallback?: boolean) => void;
  onAcceptProposal: (proposal: ReplyProposalItem) => void;
  onAcceptAllVerified: () => void;
}

export function ClientReplyPanel({
  replyText,
  onChangeReplyText,
  isApplying,
  errorMessage,
  errorFallbackAvailable,
  evaluation,
  acceptedIds,
  currentReadiness,
  onApplyReply,
  onAcceptProposal,
  onAcceptAllVerified,
}: ClientReplyPanelProps) {
  const textareaId = useId();
  const helperId = `${textareaId}-help`;
  const trimmedReply = replyText.trim();

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!trimmedReply || isApplying) return;
    onApplyReply(false);
  };

  const unacceptedVerifiedCount = evaluation
    ? evaluation.proposals.filter(
        (p) => p.can_accept && p.quote_verified && !acceptedIds.has(p.item_id)
      ).length
    : 0;

  return (
    <section
      aria-labelledby="reply-loop-heading"
      className="br-panel p-5 md:p-6 space-y-5 min-w-0"
    >
      <div
        className="flex flex-wrap items-start justify-between gap-3 pb-4"
        style={{ borderBlockEnd: "1px solid var(--color-border)" }}
      >
        <div className="min-w-0">
          <h2 id="reply-loop-heading" className="br-section-title flex items-center gap-2">
            <MessageSquareReply
              size={20}
              strokeWidth={1.6}
              className="shrink-0"
              style={{ color: "var(--royal-indigo)" }}
              aria-hidden="true"
            />
            <span>Client reply verification</span>
          </h2>
          <p id={helperId} className="text-sm mt-1 break-words" style={{ color: "var(--color-ink-secondary)" }}>
            Paste the client's answers below to propose evidence-verified status upgrades. Nothing applies until you accept.
          </p>
        </div>
      </div>

      <form onSubmit={handleSubmit} className="space-y-3">
        <div>
          <label
            htmlFor={textareaId}
            className="block text-sm font-medium mb-1.5"
            style={{ color: "var(--color-ink)" }}
          >
            Paste client's reply
          </label>
          <textarea
            id={textareaId}
            rows={4}
            value={replyText}
            onChange={(e) => onChangeReplyText(e.target.value)}
            aria-describedby={helperId}
            placeholder="Paste what the client replied (for example: pages needed, target launch date, payment gateway choice)…"
            className="br-field text-sm resize-y min-h-[110px]"
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-xs break-words" style={{ color: "var(--color-ink-muted)" }}>
            Reply text stays in your browser session and is not stored on the server.
          </p>

          <button
            type="submit"
            disabled={!trimmedReply || isApplying}
            className="br-btn br-btn-primary shrink-0 whitespace-nowrap"
          >
            {isApplying ? (
              <>
                <Loader2 size={16} strokeWidth={1.75} className="animate-spin" aria-hidden="true" />
                <span>Checking reply…</span>
              </>
            ) : (
              <span>Apply reply</span>
            )}
          </button>
        </div>
      </form>

      {errorMessage && (
        <div
          role="alert"
          className="rounded-md p-3 text-sm space-y-2"
          style={{
            backgroundColor: "var(--color-missing-bg)",
            color: "var(--color-missing-ink)",
            border: "1px solid var(--color-missing-border)",
          }}
        >
          <div className="flex items-start gap-2">
            <AlertCircle size={18} strokeWidth={1.5} className="shrink-0 mt-0.5" aria-hidden="true" />
            <span className="break-words min-w-0">{errorMessage}</span>
          </div>
          {errorFallbackAvailable && !isApplying && trimmedReply && (
            <div className="flex flex-wrap gap-2 pl-6">
              <button
                type="button"
                className="br-btn br-btn-secondary text-xs"
                onClick={() => onApplyReply(false)}
              >
                Retry
              </button>
              <button
                type="button"
                className="br-btn br-btn-secondary text-xs"
                onClick={() => onApplyReply(true)}
              >
                Use rule-based fallback
              </button>
            </div>
          )}
        </div>
      )}

      {evaluation && (
        <div className="pt-4 br-row-divider space-y-4 min-w-0">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-1 min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-sm font-semibold" style={{ color: "var(--color-ink)" }}>
                  Proposed status changes
                </h3>
                {evaluation.engine === "fallback" ? (
                  <span className="br-tag br-tag-unclear">Rule-based fallback</span>
                ) : (
                  <span className="br-tag br-tag-confirmed">Verified against reply</span>
                )}
              </div>
              <p className="text-xs br-num break-words" style={{ color: "var(--color-ink-secondary)" }}>
                Readiness score preview: {evaluation.before_readiness.score}% ({evaluation.before_readiness.label})
                {" -> "}
                Current: {currentReadiness.score}% ({currentReadiness.label})
                {" | "}
                If all accepted: {evaluation.projected_after_readiness.score}% ({evaluation.projected_after_readiness.label})
              </p>
              {evaluation.fallback_reason && (
                <p className="text-xs break-words" style={{ color: "var(--color-unclear-ink)" }}>
                  {evaluation.fallback_reason}
                </p>
              )}
            </div>

            {unacceptedVerifiedCount > 0 && (
              <button
                type="button"
                className="br-btn br-btn-primary text-xs shrink-0"
                onClick={onAcceptAllVerified}
              >
                <CheckCheck size={14} strokeWidth={1.75} aria-hidden="true" />
                <span>Accept all verified ({unacceptedVerifiedCount})</span>
              </button>
            )}
          </div>

          {evaluation.proposals.length === 0 ? (
            <p className="text-sm py-2" style={{ color: "var(--color-ink-muted)" }}>
              No open items matched for evaluation.
            </p>
          ) : (
            <ul className="divide-y" style={{ borderColor: "var(--color-border)" }}>
              {evaluation.proposals.map((prop) => {
                const isAccepted = acceptedIds.has(prop.item_id);
                const changed = prop.old_status !== prop.new_status;
                return (
                  <li key={prop.item_id} className="py-3.5 space-y-2 min-w-0">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <p
                        className="text-sm font-semibold break-words min-w-0 flex-1"
                        style={{ color: "var(--color-ink)" }}
                      >
                        {prop.item_label}
                      </p>

                      <div className="flex flex-wrap items-center gap-1.5">
                        <StatusBadge status={prop.old_status} compact />
                        <ArrowRight
                          size={14}
                          strokeWidth={1.75}
                          style={{ color: "var(--color-ink-muted)" }}
                          aria-hidden="true"
                        />
                        <StatusBadge status={prop.new_status} compact />
                      </div>
                    </div>

                    {prop.reply_quote ? (
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span
                          className="rounded px-2 py-1 br-mono break-words max-w-full"
                          style={{
                            backgroundColor: "var(--color-surface-raised)",
                            color: "var(--color-ink)",
                          }}
                        >
                          Reply quote: “{prop.reply_quote}”
                        </span>
                        {prop.quote_verified ? (
                          <span className="br-tag br-tag-confirmed">
                            <ShieldCheck size={12} strokeWidth={1.75} className="shrink-0" aria-hidden="true" />
                            <span>Verified in reply</span>
                          </span>
                        ) : (
                          <span className="br-tag br-tag-missing">Quote not found in reply</span>
                        )}
                      </div>
                    ) : (
                      <p className="text-xs break-words" style={{ color: "var(--color-ink-muted)" }}>
                        No supporting quote matched in client reply.
                      </p>
                    )}

                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-xs break-words min-w-0 flex-1" style={{ color: "var(--color-ink-secondary)" }}>
                        {prop.reason}
                      </p>

                      {isAccepted ? (
                        <span className="br-tag br-tag-confirmed">
                          <Check size={12} strokeWidth={2} className="shrink-0" aria-hidden="true" />
                          <span>Accepted</span>
                        </span>
                      ) : prop.can_accept && changed ? (
                        <button
                          type="button"
                          className="br-btn br-btn-secondary text-xs shrink-0"
                          onClick={() => onAcceptProposal(prop)}
                        >
                          <Check size={14} strokeWidth={1.75} aria-hidden="true" />
                          <span>Accept</span>
                        </button>
                      ) : null}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}
