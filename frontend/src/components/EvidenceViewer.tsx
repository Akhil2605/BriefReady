import type { EvidenceItem } from "../types/brief";

interface EvidenceViewerProps {
  originalRequest: string;
  projectType: string;
  evidence: EvidenceItem[];
  activeQuote: string | null;
  onClearActiveQuote: () => void;
}

interface TextSegment {
  text: string;
  highlighted: boolean;
  active: boolean;
}

function buildHighlightedSegments(
  source: string,
  evidence: EvidenceItem[],
  activeQuote: string | null
): TextSegment[] {
  const ranges: Array<{ start: number; end: number; active: boolean }> = [];

  for (const item of evidence) {
    if (item.start_index >= 0 && item.end_index > item.start_index && item.end_index <= source.length) {
      const isActive =
        activeQuote !== null &&
        item.quote.trim().toLowerCase() === activeQuote.trim().toLowerCase();
      if (isActive) {
        ranges.push({ start: item.start_index, end: item.end_index, active: true });
      }
    }
  }

  if (activeQuote) {
    const idx = source.toLowerCase().indexOf(activeQuote.trim().toLowerCase());
    if (idx !== -1) {
      ranges.push({
        start: idx,
        end: idx + activeQuote.trim().length,
        active: true,
      });
    }
  }

  if (ranges.length === 0) {
    return [{ text: source, highlighted: false, active: false }];
  }

  // Sort by start, preferring active spans when resolving overlaps.
  ranges.sort((a, b) => a.start - b.start || (a.active === b.active ? 0 : a.active ? -1 : 1));

  const merged: Array<{ start: number; end: number; active: boolean }> = [];
  for (const r of ranges) {
    const prev = merged[merged.length - 1];
    if (!prev || r.start >= prev.end) {
      merged.push({ ...r });
    } else if (r.active && !prev.active) {
      // Split or promote active span
      if (r.start > prev.start) {
        const oldEnd = prev.end;
        prev.end = r.start;
        merged.push({ ...r });
        if (oldEnd > r.end) {
          merged.push({ start: r.end, end: oldEnd, active: false });
        }
      } else {
        prev.active = true;
        prev.end = Math.max(prev.end, r.end);
      }
    } else {
      prev.end = Math.max(prev.end, r.end);
      prev.active = prev.active || r.active;
    }
  }

  const segments: TextSegment[] = [];
  let cursor = 0;
  for (const span of merged) {
    if (span.start > cursor) {
      segments.push({
        text: source.slice(cursor, span.start),
        highlighted: false,
        active: false,
      });
    }
    segments.push({
      text: source.slice(span.start, span.end),
      highlighted: true,
      active: span.active,
    });
    cursor = span.end;
  }
  if (cursor < source.length) {
    segments.push({
      text: source.slice(cursor),
      highlighted: false,
      active: false,
    });
  }
  return segments;
}

export function EvidenceViewer({
  originalRequest,
  projectType,
  evidence,
  activeQuote,
  onClearActiveQuote,
}: EvidenceViewerProps) {
  const segments = buildHighlightedSegments(originalRequest, evidence, activeQuote);

  return (
    <aside
      aria-labelledby="original-evidence-heading"
      className="br-panel p-5 br-sticky-evidence"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 pb-3" style={{ borderBlockEnd: "1px solid var(--color-border)" }}>
        <div>
          <h2 id="original-evidence-heading" className="text-base font-semibold" style={{ color: "var(--color-ink)" }}>
            Original request evidence
          </h2>
          <p className="text-xs mt-0.5" style={{ color: "var(--color-ink-muted)" }}>
            Unmodified source text
          </p>
        </div>
        <span className="br-tag br-tag-pending">{projectType}</span>
      </div>

      <div
        className="mt-4 p-3.5 rounded-md text-sm leading-relaxed whitespace-pre-wrap"
        style={{
          backgroundColor: "var(--color-surface-raised)",
          color: "var(--color-ink)",
        }}
      >
        {segments.map((seg, idx) =>
          seg.highlighted ? (
            <mark
              key={idx}
              className={`br-quote-mark ${seg.active ? "br-quote-mark-active" : ""}`}
            >
              {seg.text}
            </mark>
          ) : (
            <span key={idx}>{seg.text}</span>
          )
        )}
      </div>

      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs" style={{ color: "var(--color-ink-muted)" }}>
        <span className="br-num">
          {evidence.length} traced span{evidence.length === 1 ? "" : "s"}
        </span>
        {activeQuote && (
          <button
            type="button"
            onClick={onClearActiveQuote}
            className="underline font-medium"
            style={{ color: "var(--royal-indigo)" }}
          >
            Clear highlight
          </button>
        )}
      </div>
    </aside>
  );
}
