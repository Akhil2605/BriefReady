import { useRef, useState } from "react";
import { Eraser, Loader2, Sparkles, FileText, AlertCircle } from "lucide-react";

export const SAMPLE_CLIENT_REQUEST =
  "Build a modern website quickly. It should look attractive and be easy to use.";

const MAX_CHARS = 12000;
const MIN_CHARS = 5;

interface RequestAnalyzerProps {
  formResetKey: number;
  value: string;
  onChange: (value: string) => void;
  isAnalyzing: boolean;
  progressMessage?: string | null;
  errorMessage: string | null;
  errorFallbackAvailable?: boolean;
  hasExistingAnalysis: boolean;
  onAnalyze: () => void;
  onRetryAnalyze?: () => void;
  onRunFallback?: () => void;
  onRequestClearWorkspace: () => void;
  textareaRef: React.RefObject<HTMLTextAreaElement | null>;
}

export function RequestAnalyzer({
  formResetKey,
  value,
  onChange,
  isAnalyzing,
  progressMessage,
  errorMessage,
  errorFallbackAvailable = false,
  hasExistingAnalysis,
  onAnalyze,
  onRetryAnalyze,
  onRunFallback,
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
              className="mt-3 rounded-md p-3 text-sm"
              style={{
                backgroundColor: "var(--color-missing-bg)",
                color: "var(--color-missing-ink)",
                border: "1px solid var(--color-missing-border)",
              }}
            >
              <div className="flex items-start gap-2">
                <AlertCircle size={18} strokeWidth={1.5} className="shrink-0 mt-0.5" aria-hidden="true" />
                <span>{displayedError}</span>
              </div>
              {!clientValidationError && errorFallbackAvailable && !isAnalyzing && (
                <div className="mt-3 flex flex-wrap items-center gap-2 pl-6">
                  {onRetryAnalyze && (
                    <button
                      type="button"
                      className="br-btn br-btn-secondary"
                      onClick={onRetryAnalyze}
                    >
                      Retry Analysis
                    </button>
                  )}
                  {onRunFallback && (
                    <button
                      type="button"
                      className="br-btn br-btn-secondary"
                      onClick={onRunFallback}
                    >
                      Run Basic Offline Review
                    </button>
                  )}
                </div>
              )}
            </div>
          )}

          <div className="mt-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="text-sm min-h-[20px]" aria-live="polite" style={{ color: "var(--color-ink-muted)" }}>
              {isAnalyzing && (
                <span className="inline-flex items-center gap-2 font-medium" style={{ color: "var(--primary-indigo)" }}>
                  <Loader2 size={15} strokeWidth={1.75} className="animate-spin" aria-hidden="true" />
                  <span>{progressMessage || "Analyzing request…"}</span>
                </span>
              )}
            </div>

            <button
              type="submit"
              disabled={isAnalyzing}
              className="br-btn br-btn-primary shrink-0 whitespace-nowrap"
            >
              {isAnalyzing ? (
                <>
                  <Loader2 size={16} strokeWidth={1.75} className="animate-spin" aria-hidden="true" />
                  <span>Analyzing…</span>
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
