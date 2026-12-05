import { ArrowDown } from "lucide-react";

interface LandingIntroProps {
  onStartReviewing: () => void;
  onTrySample: () => void;
}

export function LandingIntro({ onStartReviewing, onTrySample }: LandingIntroProps) {
  return (
    <section className="py-6 md:py-8" aria-labelledby="hero-heading">
      <div className="br-container br-hero-grid">
        <div>
          <h1 id="hero-heading" className="br-hero-title">
            Make the unknown visible before work begins
          </h1>
          <p className="br-hero-subtitle mt-4">
            Paste a client request to separate evidenced requirements, unclear wording, and missing scope.
          </p>

          <div className="mt-6 flex flex-wrap items-center gap-3">
            <button
              type="button"
              className="br-btn br-btn-primary"
              onClick={onStartReviewing}
            >
              <span>Start Reviewing</span>
              <ArrowDown size={16} strokeWidth={1.5} aria-hidden="true" />
            </button>
            <button
              type="button"
              className="br-btn br-btn-secondary"
              onClick={onTrySample}
            >
              <span>Load Sample Request</span>
            </button>
          </div>
        </div>

        {/* Realistic Preview of BriefReady Output */}
        <aside
          aria-label="Sample analysis preview"
          className="br-panel p-5 md:p-6"
        >
          <div className="flex items-center justify-between gap-2 pb-3" style={{ borderBlockEnd: "1px solid var(--color-border)" }}>
            <h2 className="text-sm font-semibold" style={{ color: "var(--color-ink)" }}>
              Sample review output
            </h2>
            <span className="br-tag br-tag-pending">Website Development</span>
          </div>

          <div className="mt-4">
            <p className="text-xs font-medium mb-1" style={{ color: "var(--color-ink-muted)" }}>
              Client request
            </p>
            <p
              className="p-3 rounded-md text-sm leading-relaxed"
              style={{ backgroundColor: "var(--color-surface-raised)", color: "var(--color-ink)" }}
            >
              “Build a modern website quickly. It should look attractive and be easy to use.”
            </p>
          </div>

          <div className="mt-4 space-y-3">
            <div className="pt-3 br-row-divider flex items-start justify-between gap-3">
              <div>
                <span className="br-tag br-tag-confirmed">Confirmed</span>
                <p className="text-sm font-medium mt-1" style={{ color: "var(--color-ink)" }}>
                  Build a website
                </p>
                <p className="text-xs br-mono mt-0.5" style={{ color: "var(--color-ink-muted)" }}>
                  Evidence: “website”
                </p>
              </div>
            </div>

            <div className="pt-3 br-row-divider">
              <span className="br-tag br-tag-unclear">Unclear</span>
              <p className="text-sm font-medium mt-1" style={{ color: "var(--color-ink)" }}>
                “modern”, “quickly”, “attractive”, “easy to use”
              </p>
              <p className="text-xs mt-0.5" style={{ color: "var(--color-ink-muted)" }}>
                Subjective goals without pages, examples, or launch date.
              </p>
            </div>

            <div className="pt-3 br-row-divider">
              <span className="br-tag br-tag-missing">Missing</span>
              <p className="text-sm font-medium mt-1" style={{ color: "var(--color-ink)" }}>
                Required pages, content owner, deadline, and acceptance criteria
              </p>
            </div>
          </div>
        </aside>
      </div>
    </section>
  );
}
