import { useRef, useState } from "react";
import { Eraser, Globe, Loader2, Sparkles, FileText, AlertCircle } from "lucide-react";

export const SAMPLE_CLIENT_REQUEST =
  "Build a modern website quickly. It should look attractive and be easy to use.";

const MAX_CHARS = 12000;
const MIN_CHARS = 5;

interface RequestAnalyzerProps {
  formResetKey: number;
  value: string;
  onChange: (value: string) => void;
  useWebResearch: boolean;
  onToggleWebResearch: (next: boolean) => void;
  webResearchAvailable: boolean;
  isAnalyzing: boolean;
  errorMessage: string | null;
  hasExistingAnalysis: boolean;
  onAnalyze: () => void;
  onRequestClearWorkspace: () => void;
  textareaRef: React.RefObject<HTMLTextAreaElement | null>;
}

export function RequestAnalyzer({
  formResetKey,
  value,
  onChange,
  useWebResearch,
  onToggleWebResearch,
  webResearchAvailable,
  isAnalyzing,
  errorMessage,
  hasExistingAnalysis,
  onAnalyze,
  onRequestClearWorkspace,
  textareaRef,
}: RequestAnalyzerProps) {
  const [touched, setTouched] = useState(false);
  const errorBoxRef = useRef<HTMLDivElement>(null);

  const trimmedLen = value.trim().length;
  const charCount = value.length;
  const isOverLimit = charCount > MAX_CHARS;
  const isTooShort = trimmedLen > 0 && trimmedLen < MIN_CHARS;
  const isEmptyOnSubmit = touched && trimmedLen === 0;

  let clientValidationError: string | null = null;
  if (isOverLimit) {
    clientValidationError = `Request exceeds ${MAX_CHARS.toLocaleString()} characters (${charCount.toLocaleString()} entered). Shorten the pasted text before analyzing.`;
  } else if (isTooShort && touched) {
    clientValidationError = `Enter at least ${MIN_CHARS} characters so BriefReady can extract requirements.`;
  } else if (isEmptyOnSubmit) {
    clientValidationError = "Paste a client project request before starting analysis.";
  }

  const displayedError = clientValidationError || errorMessage;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (isAnalyzing) return;
    setTouched(true);
    if (trimmedLen === 0 || trimmedLen < MIN_CHARS || isOverLimit) {
      textareaRef.current?.focus();
      return;
    }
    onAnalyze();
  };

  const handleClear = () => {
    if (hasExistingAnalysis) {
      onRequestClearWorkspace();
      return;
    }
    setTouched(false);
    onChange("");
    textareaRef.current?.focus({ preventScroll: true });
  };

  return (
    <section
      id="analyzer"
      className="pb-10 br-anchor-target"
      aria-labelledby="analyzer-heading"
    >
      <div className="br-container">
        <form
          key={formResetKey}
          onSubmit={handleSubmit}
          noValidate
          className="br-panel p-5 md:p-6"
          aria-labelledby="analyzer-heading"
        >
          <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
            <div>
              <h2 id="analyzer-heading" className="br-section-title">
                Client request analyzer
              </h2>
              <p className="text-sm mt-1" style={{ color: "var(--color-ink-secondary)" }}>
                Paste the raw message from your client. BriefReady preserves your original wording as evidence.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                className="br-btn br-btn-ghost"
                disabled={isAnalyzing}
                onClick={() => {
                  setTouched(false);
                  onChange(SAMPLE_CLIENT_REQUEST);
                  textareaRef.current?.focus();
                }}
              >
                <FileText size={16} strokeWidth={1.5} aria-hidden="true" />
                <span>Use sample request</span>
              </button>

              <button
                type="button"
                className="br-btn br-btn-ghost"
                disabled={isAnalyzing || (!value && !hasExistingAnalysis)}
                onClick={handleClear}
              >
                <Eraser size={16} strokeWidth={1.5} aria-hidden="true" />
                <span>{hasExistingAnalysis ? "Clear workspace" : "Clear"}</span>
              </button>
            </div>
          </div>

          <div className="flex flex-col gap-2">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <label
                htmlFor="client-request-input"
                className="text-sm font-medium"
                style={{ color: "var(--color-ink)" }}
              >
                Client request text
              </label>
              <span
                id="client-request-count"
                className="text-xs br-mono"
                style={{
                  color: isOverLimit
                    ? "var(--color-missing-ink)"
                    : "var(--color-ink-muted)",
                }}
              >
                {charCount.toLocaleString()} / {MAX_CHARS.toLocaleString()} characters
              </span>
            </div>

            <textarea
              ref={textareaRef}
              id="client-request-input"
              name="client_request"
              rows={5}
              required
              minLength={MIN_CHARS}
              maxLength={MAX_CHARS + 500}
              value={value}
              onChange={(e) => {
                onChange(e.target.value);
              }}
              onBlur={() => setTouched(true)}
              aria-invalid={displayedError ? "true" : "false"}
              aria-describedby={
                displayedError ? "client-request-error client-request-count" : "client-request-count"
              }
              placeholder="Example: Create an e-commerce website for clothing. Users should browse products, add products to their cart and purchase them. Deliver within two months."
              className="br-field resize-y min-h-[140px]"
            />
          </div>

          {displayedError && (
            <div
              id="client-request-error"
              ref={errorBoxRef}
              role="alert"
              className="mt-3 flex items-start gap-2 rounded-md p-3 text-sm"
              style={{
                backgroundColor: "var(--color-missing-bg)",
                color: "var(--color-missing-ink)",
                border: "1px solid var(--color-missing-border)",
              }}
            >
              <AlertCircle size={18} strokeWidth={1.5} className="shrink-0 mt-0.5" aria-hidden="true" />
              <span>{displayedError}</span>
            </div>
          )}

          <div className="mt-5 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <label className="inline-flex items-start gap-2.5 text-sm cursor-pointer">
              <input
                type="checkbox"
                checked={useWebResearch}
                disabled={isAnalyzing || !webResearchAvailable}
                onChange={(e) => onToggleWebResearch(e.target.checked)}
                className="mt-1 h-4 w-4 rounded"
                style={{ accentColor: "var(--royal-indigo)" }}
              />
              <span>
                <span className="inline-flex items-center gap-1.5 font-medium" style={{ color: "var(--color-ink)" }}>
                  <Globe size={15} strokeWidth={1.5} aria-hidden="true" />
                  <span>Include optional external web research</span>
                </span>
                <span className="block text-xs mt-0.5" style={{ color: "var(--color-ink-muted)" }}>
                  {webResearchAvailable
                    ? "Searches Google only when technical standards or third-party APIs need verification; sources stay separate from client facts."
                    : "Unavailable when Gemini API is offline; core analysis runs via fallback."}
                </span>
              </span>
            </label>

            <button
              type="submit"
              disabled={isAnalyzing}
              className="br-btn br-btn-primary shrink-0 whitespace-nowrap"
            >
              {isAnalyzing ? (
                <>
                  <Loader2 size={16} strokeWidth={1.75} className="animate-spin" aria-hidden="true" />
                  <span>Analyzing Request…</span>
                </>
              ) : (
                <>
                  <Sparkles size={16} strokeWidth={1.5} aria-hidden="true" />
                  <span>Analyze Request</span>
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </section>
  );
}
