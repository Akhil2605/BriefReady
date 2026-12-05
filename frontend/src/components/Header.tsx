import { FileSearch, RotateCcw } from "lucide-react";
import type { HealthStatus } from "../types/brief";

interface HeaderProps {
  health: HealthStatus | null;
  hasResults: boolean;
  onStartReviewing: () => void;
  onNewAnalysis: () => void;
}

export function Header({
  health,
  hasResults,
  onStartReviewing,
  onNewAnalysis,
}: HeaderProps) {
  const aiLabel = !health
    ? "Checking API"
    : health.ai_configured
      ? `Gemini ready (${health.model})`
      : "Fallback analyzer mode";

  return (
    <header className="br-header">
      <div className="br-container br-header-inner">
        <a href="#top" className="br-wordmark">
          <FileSearch size={20} strokeWidth={1.75} aria-hidden="true" />
          <span>BriefReady</span>
        </a>

        <nav aria-label="Workspace actions" className="flex flex-wrap items-center gap-3">
          <span className="br-header-status" title="Current backend analysis engine status">
            {aiLabel}
          </span>

          {hasResults ? (
            <button
              type="button"
              className="br-btn br-btn-header"
              onClick={onNewAnalysis}
            >
              <RotateCcw size={16} strokeWidth={1.5} aria-hidden="true" />
              <span>New Analysis</span>
            </button>
          ) : (
            <button
              type="button"
              className="br-btn br-btn-header"
              onClick={onStartReviewing}
            >
              <span>Start Reviewing</span>
            </button>
          )}
        </nav>
      </div>
    </header>
  );
}
