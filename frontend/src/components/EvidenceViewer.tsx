import { useEffect, useMemo, useRef } from "react";
import type { EvidenceItem } from "../types/brief";

export interface HighlightSegment {
  text: string;
  start: number;
  end: number;
  highlighted: boolean;
  active: boolean;
  itemIds: string[];
}

interface MergedRange {
  start: number;
  end: number;
  itemIds: string[];
  active: boolean;
}

/**
 * Resolve verified character offsets, merge overlapping ranges, and split
 * source text into plain React text segments and semantic <mark> ranges.
 */
export function buildEvidenceSegments(
  source: string,
  evidence: EvidenceItem[],
  activeItemId: string | null,
  activeQuote: string | null
): HighlightSegment[] {
  const rawRanges: Array<{ start: number; end: number; itemId: string; active: boolean }> = [];

  for (const item of evidence) {
    if (item.evidence_verified === false) continue;
    const start =
      typeof item.start_offset === "number" && item.start_offset >= 0
        ? item.start_offset
        : item.start_index;
    const end =
      typeof item.end_offset === "number" && item.end_offset > start
        ? item.end_offset
        : item.end_index;
    if (start >= 0 && end > start && end <= source.length) {
      const matchesId = activeItemId !== null && item.item_id === activeItemId;
      const matchesQuote =
        activeQuote !== null &&
        item.quote.trim().toLowerCase() === activeQuote.trim().toLowerCase();
      rawRanges.push({
        start,
        end,
        itemId: item.item_id,
        active: matchesId || matchesQuote,
      });
    }
  }

  if (!rawRanges.some((r) => r.active) && activeQuote) {
    const q = activeQuote.trim();
    const idx = q ? source.toLowerCase().indexOf(q.toLowerCase()) : -1;
    if (idx !== -1) {
      rawRanges.push({
        start: idx,
        end: idx + q.length,
        itemId: activeItemId ?? "",
        active: true,
      });
    }
  }

  if (rawRanges.length === 0) {
    return [
      {
        text: source,
        start: 0,
        end: source.length,
        highlighted: false,
        active: false,
        itemIds: [],
      },
    ];
  }

  rawRanges.sort((a, b) => a.start - b.start || a.end - b.end);

  const merged: MergedRange[] = [];
  for (const r of rawRanges) {
    const prev = merged[merged.length - 1];
    if (!prev || r.start >= prev.end) {
      merged.push({
        start: r.start,
        end: r.end,
        itemIds: r.itemId ? [r.itemId] : [],
        active: r.active,
      });
    } else {
      prev.end = Math.max(prev.end, r.end);
      if (r.itemId && !prev.itemIds.includes(r.itemId)) {
        prev.itemIds.push(r.itemId);
      }
      prev.active = prev.active || r.active;
    }
  }

  const segments: HighlightSegment[] = [];
  let cursor = 0;
  for (const span of merged) {
    if (span.start > cursor) {
      segments.push({
        text: source.slice(cursor, span.start),
        start: cursor,
        end: span.start,
        highlighted: false,
        active: false,
        itemIds: [],
      });
    }
    segments.push({
      text: source.slice(span.start, span.end),
      start: span.start,
      end: span.end,
      highlighted: true,
      active: span.active,
      itemIds: span.itemIds,
    });
    cursor = span.end;
  }
  if (cursor < source.length) {
    segments.push({
      text: source.slice(cursor),
      start: cursor,
      end: source.length,
      highlighted: false,
      active: false,
      itemIds: [],
    });
  }
  return segments;
}

interface EvidenceViewerProps {
  originalRequest: string;
  projectType: string;
  evidence: EvidenceItem[];
  activeItemId: string | null;
  activeQuote: string | null;
  scrollTriggerKey?: number;
  onFocusItemFromHighlight?: (itemId: string, quote: string) => void;
  onClearActiveQuote: () => void;
}

export function EvidenceViewer({
  originalRequest,
  projectType,
  evidence,
  activeItemId,
  activeQuote,
  scrollTriggerKey = 0,
  onFocusItemFromHighlight,
  onClearActiveQuote,
}: EvidenceViewerProps) {
  const segments = useMemo(
    () => buildEvidenceSegments(originalRequest, evidence, activeItemId, activeQuote),
    [originalRequest, evidence, activeItemId, activeQuote]
  );

  const activeMarkRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!activeItemId && !activeQuote) return;
    const el = activeMarkRef.current;
    if (!el) return;
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    el.scrollIntoView({
      behavior: reducedMotion ? "auto" : "smooth",
      block: "nearest",
    });
  }, [activeItemId, activeQuote, scrollTriggerKey]);

  const verifiedCount = evidence.filter((e) => e.evidence_verified !== false).length;

  return (
    <aside
      aria-labelledby="original-evidence-heading"
      className="br-panel p-5 br-sticky-evidence min-w-0"
    >
      <div
        className="flex flex-wrap items-center justify-between gap-2 pb-3"
        style={{ borderBlockEnd: "1px solid var(--color-border)" }}
      >
        <div className="min-w-0">
          <h2
            id="original-evidence-heading"
            className="text-base font-semibold break-words"
            style={{ color: "var(--color-ink)" }}
          >
            Original request evidence
          </h2>
          <p className="text-xs mt-0.5" style={{ color: "var(--color-ink-muted)" }}>
            Select any linked phrase to focus its finding
          </p>
        </div>
        <span className="br-tag br-tag-pending break-words">{projectType}</span>
      </div>

      <div
        className="mt-4 p-3.5 rounded-md text-sm leading-relaxed whitespace-pre-wrap break-words min-w-0"
        style={{
          backgroundColor: "var(--color-surface-raised)",
          color: "var(--color-ink)",
        }}
      >
        {segments.map((seg) => {
          if (!seg.highlighted) {
            return <span key={`txt-${seg.start}-${seg.end}`}>{seg.text}</span>;
          }

          const linkedId = seg.itemIds[0] ?? "";
          return (
            <mark
              key={`mk-${seg.start}-${seg.end}`}
              ref={seg.active ? activeMarkRef : undefined}
              data-active={seg.active ? "true" : "false"}
              data-evidence-span={`${seg.start}-${seg.end}`}
              className={`br-quote-mark ${
                seg.active ? "br-quote-mark-active" : "br-quote-mark-linked"
              }`}
            >
              <button
                type="button"
                className="br-evidence-inline-btn"
                aria-pressed={seg.active}
                aria-label={`Jump to linked finding for phrase: ${seg.text}`}
                onClick={() => {
                  if (linkedId && onFocusItemFromHighlight) {
                    onFocusItemFromHighlight(linkedId, seg.text);
                  }
                }}
              >
                {seg.text}
              </button>
            </mark>
          );
        })}
      </div>

      <div
        className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs"
        style={{ color: "var(--color-ink-muted)" }}
      >
        <span className="br-num">
          {verifiedCount} verified span{verifiedCount === 1 ? "" : "s"}
        </span>
        {(activeQuote || activeItemId) && (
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
