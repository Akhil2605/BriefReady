import { AlertTriangle, CheckCircle2, Gauge, HelpCircle } from "lucide-react";
import type { ReadinessSummary } from "../types/brief";

interface ReadinessScoreBarProps {
  readiness: ReadinessSummary;
}

function bandStyle(band: ReadinessSummary["band"]): {
  tagClass: string;
  fillColor: string;
  icon: "ready" | "clarify" | "not_ready";
} {
  if (band === "Ready to plan") {
    return {
      tagClass: "br-tag-confirmed",
      fillColor: "var(--color-confirmed-ink)",
      icon: "ready",
    };
  }
  if (band === "Needs clarification") {
    return {
      tagClass: "br-tag-unclear",
      fillColor: "var(--color-unclear-ink)",
      icon: "clarify",
    };
  }
  return {
    tagClass: "br-tag-missing",
    fillColor: "var(--color-missing-ink)",
    icon: "not_ready",
  };
}

export function ReadinessScoreBar({ readiness }: ReadinessScoreBarProps) {
  const style = bandStyle(readiness.band);

  return (
    <section
      aria-labelledby="readiness-heading"
      className="br-panel p-4 md:p-5 min-w-0"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5 min-w-0">
          <Gauge
            size={20}
            strokeWidth={1.6}
            className="shrink-0"
            style={{ color: "var(--royal-indigo)" }}
            aria-hidden="true"
          />
          <h2
            id="readiness-heading"
            className="text-sm font-semibold break-words"
            style={{ color: "var(--color-ink)" }}
          >
            Specification readiness score
          </h2>
          <span className={`br-tag br-status-tag ${style.tagClass}`}>
            {style.icon === "ready" ? (
              <CheckCircle2 size={13} strokeWidth={1.75} className="shrink-0" aria-hidden="true" />
            ) : style.icon === "clarify" ? (
              <HelpCircle size={13} strokeWidth={1.75} className="shrink-0" aria-hidden="true" />
            ) : (
              <AlertTriangle size={13} strokeWidth={1.75} className="shrink-0" aria-hidden="true" />
            )}
            <span>{readiness.band}</span>
          </span>
        </div>

        <div className="flex flex-wrap items-baseline gap-2.5 min-w-0">
          <span
            className="text-xl font-semibold br-num"
            style={{ color: "var(--color-ink)" }}
          >
            {readiness.score}%
          </span>
          <span className="text-sm br-num break-words" style={{ color: "var(--color-ink-secondary)" }}>
            {readiness.label}
          </span>
        </div>
      </div>

      <div className="mt-3">
        <progress
          className="visually-hidden"
          value={readiness.score}
          max={100}
          aria-label="Specification readiness score"
          aria-valuetext={`${readiness.score}% ${readiness.band}, ${readiness.label}`}
        />
        <div className="br-progress-track" aria-hidden="true">
          <div
            className="br-progress-fill"
            style={{
              backgroundColor: style.fillColor,
              transform: `scaleX(${Math.max(0, Math.min(1, readiness.score / 100))})`,
            }}
          />
        </div>
      </div>

      <p className="text-xs mt-2 break-words" style={{ color: "var(--color-ink-muted)" }}>
        Calculated deterministically from confirmed items versus open ambiguities, missing gaps, and assumptions weighted by question priority.
      </p>
    </section>
  );
}
