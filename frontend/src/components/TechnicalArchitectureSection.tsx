import { ArrowRight, Code2 } from "lucide-react";

const ARCH_LAYERS = [
  {
    title: "1. Web Interface",
    detail: "React + TypeScript + Vite SPA rendered with accessible controls and client-side browser exports.",
  },
  {
    title: "2. API & Validation Layer",
    detail: "Flask REST & SSE routes with Pydantic v2 schemas verifying evidence offsets and strict workflow graph rules.",
  },
  {
    title: "3. Stateless Analysis & Scoring",
    detail: "Gemini streaming extraction with deterministic fallback engine and weighted specification readiness scoring.",
  },
  {
    title: "4. Local Browser Persistence",
    detail: "Zero server database; explicit saved workflows and workspace snapshots remain strictly in browser localStorage.",
  },
];

export function TechnicalArchitectureSection() {
  return (
    <section
      aria-labelledby="technical-architecture-heading"
      className="br-container pb-10"
    >
      <details className="br-panel p-5 md:p-6">
        <summary className="flex flex-wrap items-center justify-between gap-3 cursor-pointer list-none">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="br-stage-icon-box" aria-hidden="true">
              <Code2 size={16} strokeWidth={1.75} />
            </span>
            <div className="min-w-0">
              <h2
                id="technical-architecture-heading"
                className="text-base font-semibold"
                style={{ color: "var(--color-ink)" }}
              >
                Technical Architecture
              </h2>
              <p className="text-xs mt-0.5" style={{ color: "var(--color-ink-muted)" }}>
                Intended for developers and administrators only. Client project reviews live separately in How BriefReady Works above.
              </p>
            </div>
          </div>
          <span className="br-tag br-tag-neutral text-xs">View System Architecture</span>
        </summary>

        <div
          className="mt-4 pt-4 br-row-divider grid gap-3 md:grid-cols-4"
          aria-label="Technical system layers"
        >
          {ARCH_LAYERS.map((layer, index) => (
            <div key={layer.title} className="flex items-stretch gap-2">
              <div
                className="flex-1 rounded-lg p-3.5"
                style={{
                  backgroundColor: "var(--color-surface-raised)",
                  border: "1px solid var(--color-border)",
                }}
              >
                <p className="text-xs font-semibold" style={{ color: "var(--primary-indigo)" }}>
                  {layer.title}
                </p>
                <p className="text-xs mt-1 leading-relaxed" style={{ color: "var(--color-ink-secondary)" }}>
                  {layer.detail}
                </p>
              </div>
              {index < ARCH_LAYERS.length - 1 && (
                <div className="hidden md:flex items-center shrink-0" aria-hidden="true">
                  <ArrowRight size={14} strokeWidth={1.75} style={{ color: "var(--soft-violet)" }} />
                </div>
              )}
            </div>
          ))}
        </div>
      </details>
    </section>
  );
}
