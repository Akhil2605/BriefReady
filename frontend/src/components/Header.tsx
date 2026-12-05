import { FileSearch, RotateCcw } from "lucide-react";

interface HeaderProps {
  hasResults: boolean;
  onStartReviewing: () => void;
  onNewAnalysis: () => void;
}

export function Header({
  hasResults,
  onStartReviewing,
  onNewAnalysis,
}: HeaderProps) {
  return (
    <header className="br-header">
      <div className="br-container br-header-inner">
        <a href="#top" className="br-wordmark">
          <FileSearch size={20} strokeWidth={1.75} aria-hidden="true" />
          <span>BriefReady</span>
        </a>

        <nav aria-label="Workspace actions" className="flex flex-wrap items-center gap-3">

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
