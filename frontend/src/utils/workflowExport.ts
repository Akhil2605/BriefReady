import type {
  WorkflowDefinition,
  WorkflowNodeItem,
  WorkflowNodeStatus,
} from "../types/workflow";
import { getNodeDimensions } from "./workflowLayout";

interface PaletteTokens {
  primaryIndigo: string;
  royalIndigo: string;
  electricIndigo: string;
  softViolet: string;
  lavender: string;
  iceWhite: string;
  pureWhite: string;
  darkText: string;
  inkMuted: string;
  confirmedBg: string;
  confirmedInk: string;
  confirmedBorder: string;
  unclearBg: string;
  unclearInk: string;
  unclearBorder: string;
  missingBg: string;
  missingInk: string;
  missingBorder: string;
}

function cssToken(styles: CSSStyleDeclaration, name: string, fallbackVar: string): string {
  const val = styles.getPropertyValue(name).trim();
  return val || fallbackVar;
}

function readPaletteTokens(): PaletteTokens {
  const styles = getComputedStyle(document.documentElement);
  return {
    primaryIndigo: cssToken(styles, "--primary-indigo", "currentColor"),
    royalIndigo: cssToken(styles, "--royal-indigo", "currentColor"),
    electricIndigo: cssToken(styles, "--electric-indigo", "currentColor"),
    softViolet: cssToken(styles, "--soft-violet", "currentColor"),
    lavender: cssToken(styles, "--lavender", "Canvas"),
    iceWhite: cssToken(styles, "--ice-white", "Canvas"),
    pureWhite: cssToken(styles, "--pure-white", "Canvas"),
    darkText: cssToken(styles, "--dark-text", "CanvasText"),
    inkMuted: cssToken(styles, "--color-ink-muted", "CanvasText"),
    confirmedBg: cssToken(styles, "--color-confirmed-bg", "Canvas"),
    confirmedInk: cssToken(styles, "--color-confirmed-ink", "CanvasText"),
    confirmedBorder: cssToken(styles, "--color-confirmed-border", "CanvasText"),
    unclearBg: cssToken(styles, "--color-unclear-bg", "Canvas"),
    unclearInk: cssToken(styles, "--color-unclear-ink", "CanvasText"),
    unclearBorder: cssToken(styles, "--color-unclear-border", "CanvasText"),
    missingBg: cssToken(styles, "--color-missing-bg", "Canvas"),
    missingInk: cssToken(styles, "--color-missing-ink", "CanvasText"),
    missingBorder: cssToken(styles, "--color-missing-border", "CanvasText"),
  };
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function wrapLines(text: string, maxChars: number, maxLines: number): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const lines: string[] = [];
  let current = words[0];

  for (let i = 1; i < words.length; i++) {
    const cand = `${current} ${words[i]}`;
    if (cand.length <= maxChars) {
      current = cand;
    } else {
      lines.push(current);
      current = words[i];
      if (lines.length === maxLines - 1) break;
    }
  }
  if (lines.length < maxLines) {
    lines.push(current);
  }
  const joinedLen = lines.join(" ").length;
  if (joinedLen < text.trim().length && lines.length > 0) {
    const last = lines[lines.length - 1];
    lines[lines.length - 1] =
      last.length > maxChars - 3 ? `${last.slice(0, maxChars - 3)}...` : `${last}...`;
  }
  return lines;
}

function statusColors(
  status: WorkflowNodeStatus,
  palette: PaletteTokens,
  isUser = false
): { bg: string; ink: string; border: string; label: string; dashed: boolean } {
  if (isUser) {
    return {
      bg: palette.lavender,
      ink: palette.primaryIndigo,
      border: palette.electricIndigo,
      label: "User added",
      dashed: status === "unclear" || status === "missing" || status === "assumed" || status === "pending",
    };
  }
  if (status === "confirmed") {
    return {
      bg: palette.confirmedBg,
      ink: palette.confirmedInk,
      border: palette.confirmedBorder,
      label: "Confirmed",
      dashed: false,
    };
  }
  if (status === "unclear") {
    return {
      bg: palette.unclearBg,
      ink: palette.unclearInk,
      border: palette.unclearBorder,
      label: "Unclear",
      dashed: true,
    };
  }
  if (status === "missing") {
    return {
      bg: palette.missingBg,
      ink: palette.missingInk,
      border: palette.missingBorder,
      label: "Missing",
      dashed: true,
    };
  }
  return {
    bg: palette.lavender,
    ink: palette.primaryIndigo,
    border: status === "custom" ? palette.electricIndigo : palette.softViolet,
    label: status === "custom" ? "User added" : "Assumed",
    dashed: status !== "custom",
  };
}

function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.style.display = "none";
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Serialize the currently displayed/edited workflow graph into a self-contained
 * vector SVG using live canvas coordinates and theme tokens (zero external calls).
 */
export function buildWorkflowSvgMarkup(workflow: WorkflowDefinition): {
  svg: string;
  width: number;
  height: number;
} {
  const palette = readPaletteTokens();
  const nodes = workflow.nodes;
  const edges = workflow.edges;

  const PADDING = 48;
  const HEADER_H = 88;

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  const rectMap = new Map<
    string,
    { x: number; y: number; w: number; h: number; node: WorkflowNodeItem }
  >();

  for (const node of nodes) {
    const dims = getNodeDimensions(node);
    const x = node.position?.x ?? 0;
    const y = node.position?.y ?? 0;
    rectMap.set(node.id, { x, y, w: dims.width, h: dims.height, node });
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x + dims.width > maxX) maxX = x + dims.width;
    if (y + dims.height > maxY) maxY = y + dims.height;
  }

  if (!Number.isFinite(minX)) {
    minX = 0;
    minY = 0;
    maxX = 640;
    maxY = 360;
  }

  const graphW = Math.max(520, maxX - minX);
  const graphH = Math.max(240, maxY - minY);
  const width = Math.round(graphW + PADDING * 2);
  const height = Math.round(graphH + PADDING * 2 + HEADER_H);
  const offsetX = PADDING - minX;
  const offsetY = PADDING + HEADER_H - minY;

  const edgeSvg: string[] = [];
  for (const edge of edges) {
    const src = rectMap.get(edge.source);
    const tgt = rectMap.get(edge.target);
    if (!src || !tgt) continue;

    let sx = src.x + offsetX + src.w / 2;
    let sy = src.y + offsetY + src.h;
    if (src.node.type === "decision" && edge.branch === "no") {
      sx = src.x + offsetX + src.w;
      sy = src.y + offsetY + src.h / 2;
    }

    const tx = tgt.x + offsetX + tgt.w / 2;
    const ty = tgt.y + offsetY;

    const stroke =
      edge.branch === "yes"
        ? palette.confirmedInk
        : edge.branch === "no"
          ? palette.unclearInk
          : palette.royalIndigo;

    const markerId =
      edge.branch === "yes"
        ? "wf-arrow-yes"
        : edge.branch === "no"
          ? "wf-arrow-no"
          : "wf-arrow-default";

    const midY = (sy + ty) / 2;
    const pathD =
      src.node.type === "decision" && edge.branch === "no"
        ? `M ${sx} ${sy} C ${sx + 56} ${sy}, ${tx} ${ty - 56}, ${tx} ${ty}`
        : `M ${sx} ${sy} C ${sx} ${midY}, ${tx} ${midY}, ${tx} ${ty}`;

    edgeSvg.push(
      `<path d="${pathD}" fill="none" stroke="${stroke}" stroke-width="2" marker-end="url(#${markerId})" />`
    );

    if (edge.label.trim()) {
      const lx = (sx + tx) / 2 + (edge.branch === "no" ? 18 : 0);
      const ly = (sy + ty) / 2 - 4;
      const labelW = Math.max(40, Math.min(180, edge.label.length * 6.8 + 16));
      edgeSvg.push(
        `<g transform="translate(${lx}, ${ly})">` +
          `<rect x="${-labelW / 2}" y="-11" width="${labelW}" height="22" rx="6" fill="${palette.pureWhite}" stroke="${stroke}" stroke-width="1" />` +
          `<text x="0" y="4" text-anchor="middle" font-family="system-ui, sans-serif" font-size="11" font-weight="600" fill="${stroke}">${escapeXml(edge.label)}</text>` +
          `</g>`
      );
    }
  }

  const nodeSvg: string[] = [];
  for (const node of nodes) {
    const r = rectMap.get(node.id);
    if (!r) continue;
    const nx = r.x + offsetX;
    const ny = r.y + offsetY;
    const isUser = node.source === "user" || Boolean(node.isCustom);
    const st = statusColors(node.status, palette, isUser);
    const dashAttr = st.dashed ? ` stroke-dasharray="6 4"` : "";
    const missingBadgeSvg =
      node.status === "missing"
        ? `<circle cx="${nx + r.w - 16}" cy="${ny + 18}" r="7" fill="${palette.missingInk}" />` +
          `<text x="${nx + r.w - 16}" y="${ny + 22}" text-anchor="middle" font-family="system-ui, sans-serif" font-size="10" font-weight="700" fill="${palette.pureWhite}">?</text>`
        : "";

    if (node.type === "decision") {
      const cx = nx + r.w / 2;
      const cy = ny + r.h / 2;
      const pts = `${cx},${ny + 3} ${nx + r.w - 3},${cy} ${cx},${ny + r.h - 3} ${nx + 3},${cy}`;
      const titleLines = wrapLines(node.title, 20, 2);
      const lineSvg = titleLines
        .map(
          (line, idx) =>
            `<tspan x="${cx}" dy="${idx === 0 ? 0 : 14}">${escapeXml(line)}</tspan>`
        )
        .join("");
      const decMissingSvg =
        node.status === "missing"
          ? `<circle cx="${cx + 46}" cy="${ny + 37}" r="7" fill="${palette.missingInk}" />` +
            `<text x="${cx + 46}" y="${ny + 41}" text-anchor="middle" font-family="system-ui, sans-serif" font-size="10" font-weight="700" fill="${palette.pureWhite}">?</text>`
          : "";

      nodeSvg.push(
        `<g>` +
          `<polygon points="${pts}" fill="${palette.pureWhite}" stroke="${st.border}" stroke-width="2"${dashAttr} />` +
          `<rect x="${cx - 38}" y="${ny + 28}" width="76" height="18" rx="4" fill="${st.bg}" />` +
          `<text x="${cx}" y="${ny + 41}" text-anchor="middle" font-family="system-ui, sans-serif" font-size="10" font-weight="600" fill="${st.ink}">${escapeXml(st.label)}</text>` +
          decMissingSvg +
          `<text x="${cx}" y="${cy + 5}" text-anchor="middle" font-family="system-ui, sans-serif" font-size="12" font-weight="600" fill="${palette.darkText}">${lineSvg}</text>` +
          `</g>`
      );
      continue;
    }

    if (node.type === "start" || node.type === "end") {
      const titleLines = wrapLines(node.title, 24, 2);
      const termLinesSvg = titleLines
        .map(
          (line, idx) =>
            `<tspan x="${nx + r.w / 2}" dy="${idx === 0 ? 0 : 14}">${escapeXml(line)}</tspan>`
        )
        .join("");
      nodeSvg.push(
        `<g>` +
          `<rect x="${nx}" y="${ny}" width="${r.w}" height="${r.h}" rx="42" fill="${palette.pureWhite}" stroke="${st.border}" stroke-width="2"${dashAttr} />` +
          `<text x="${nx + r.w / 2}" y="${ny + 23}" text-anchor="middle" font-family="system-ui, sans-serif" font-size="10.5" font-weight="600" fill="${st.ink}">${escapeXml(st.label)}</text>` +
          `<text x="${nx + r.w / 2}" y="${ny + 42}" text-anchor="middle" font-family="system-ui, sans-serif" font-size="12" font-weight="700" fill="${palette.darkText}">${termLinesSvg}</text>` +
          missingBadgeSvg +
          `</g>`
      );
      continue;
    }

    // Rectangular process node (status + 2-line wrapped title only)
    const titleLines = wrapLines(node.title, 26, 2);
    nodeSvg.push(
      `<g>` +
        `<rect x="${nx}" y="${ny}" width="${r.w}" height="${r.h}" rx="12" fill="${palette.pureWhite}" stroke="${st.border}" stroke-width="1.85"${dashAttr} />` +
        `<rect x="${nx + 12}" y="${ny + 10}" width="76" height="18" rx="4" fill="${st.bg}" />` +
        `<text x="${nx + 50}" y="${ny + 23}" text-anchor="middle" font-family="system-ui, sans-serif" font-size="10" font-weight="600" fill="${st.ink}">${escapeXml(st.label)}</text>` +
        missingBadgeSvg +
        `<text x="${nx + 12}" y="${ny + 48}" font-family="system-ui, sans-serif" font-size="12" font-weight="700" fill="${palette.darkText}">` +
        titleLines
          .map(
            (line, i) =>
              `<tspan x="${nx + 12}" dy="${i === 0 ? 0 : 15}">${escapeXml(line)}</tspan>`
          )
          .join("") +
        `</text>` +
        `</g>`
    );
  }

  const svg =
    `<?xml version="1.0" encoding="UTF-8"?>` +
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">` +
    `<defs>` +
    `<marker id="wf-arrow-default" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M 0 1 L 10 5 L 0 9 z" fill="${palette.royalIndigo}"/></marker>` +
    `<marker id="wf-arrow-yes" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M 0 1 L 10 5 L 0 9 z" fill="${palette.confirmedInk}"/></marker>` +
    `<marker id="wf-arrow-no" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M 0 1 L 10 5 L 0 9 z" fill="${palette.unclearInk}"/></marker>` +
    `</defs>` +
    `<rect width="${width}" height="${height}" fill="${palette.pureWhite}" />` +
    `<rect x="0" y="0" width="${width}" height="74" fill="${palette.primaryIndigo}" />` +
    `<text x="${PADDING}" y="32" font-family="system-ui, sans-serif" font-size="18" font-weight="700" fill="${palette.pureWhite}">${escapeXml(workflow.title)}</text>` +
    `<text x="${PADDING}" y="54" font-family="system-ui, sans-serif" font-size="12" fill="${palette.lavender}">${escapeXml(workflow.description)}</text>` +
    edgeSvg.join("") +
    nodeSvg.join("") +
    `</svg>`;

  return { svg, width, height };
}

export function exportWorkflowSvg(workflow: WorkflowDefinition): void {
  const { svg } = buildWorkflowSvgMarkup(workflow);
  const blob = new Blob([svg], { type: "image/svg+xml;charset=utf-8" });
  triggerBlobDownload(blob, `briefready-${workflow.category}-workflow.svg`);
}

export function exportWorkflowJson(workflow: WorkflowDefinition): void {
  const payload = {
    exported_by: "BriefReady",
    exported_at: new Date().toISOString(),
    ...workflow,
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], {
    type: "application/json;charset=utf-8",
  });
  triggerBlobDownload(blob, `briefready-${workflow.category}-workflow.json`);
}

async function renderWorkflowCanvas(
  workflow: WorkflowDefinition
): Promise<{ canvas: HTMLCanvasElement; width: number; height: number }> {
  const { svg, width, height } = buildWorkflowSvgMarkup(workflow);
  const scale = Math.min(2, 2800 / Math.max(width, height, 1));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("Canvas 2D context unavailable.");
  }

  const svgBlob = new Blob([svg], { type: "image/svg+xml;charset=utf-8" });
  const svgUrl = URL.createObjectURL(svgBlob);

  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error("Could not rasterize workflow SVG."));
      image.src = svgUrl;
    });
    const palette = readPaletteTokens();
    ctx.scale(scale, scale);
    ctx.fillStyle = palette.pureWhite;
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(img, 0, 0, width, height);
    return { canvas, width, height };
  } finally {
    URL.revokeObjectURL(svgUrl);
  }
}

export async function exportWorkflowPng(workflow: WorkflowDefinition): Promise<void> {
  const { canvas } = await renderWorkflowCanvas(workflow);
  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((b) => {
      if (b) resolve(b);
      else reject(new Error("PNG encoding failed."));
    }, "image/png");
  });
  triggerBlobDownload(blob, `briefready-${workflow.category}-workflow.png`);
}

function base64ToUint8Array(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

/**
 * Build a minimal, valid single-page PDF 1.4 wrapping the rendered 2x JPEG workflow image
 * directly on the frontend without AI services or server calls.
 */
export async function exportWorkflowPdf(workflow: WorkflowDefinition): Promise<void> {
  const { canvas } = await renderWorkflowCanvas(workflow);
  const dataUrl = canvas.toDataURL("image/jpeg", 0.94);
  const jpegBase64 = dataUrl.split(",")[1] ?? "";
  const imgBytes = base64ToUint8Array(jpegBase64);

  // Page size in PDF points (72 pt/in), fitting rendered aspect ratio cleanly.
  const imgW = canvas.width;
  const imgH = canvas.height;
  const landscape = imgW >= imgH;
  const pageW = landscape ? 842 : 595;
  const pageH = landscape ? 595 : 842;
  const margin = 28;
  const availW = pageW - margin * 2;
  const availH = pageH - margin * 2;
  const fitScale = Math.min(availW / imgW, availH / imgH);
  const drawW = +(imgW * fitScale).toFixed(2);
  const drawH = +(imgH * fitScale).toFixed(2);
  const drawX = +((pageW - drawW) / 2).toFixed(2);
  const drawY = +((pageH - drawH) / 2).toFixed(2);

  const encoder = new TextEncoder();
  const chunks: Uint8Array[] = [];
  let offset = 0;
  const objOffsets: number[] = [0];

  const pushText = (text: string) => {
    const encoded = encoder.encode(text);
    chunks.push(encoded);
    offset += encoded.length;
  };
  const pushBytes = (bytes: Uint8Array) => {
    chunks.push(bytes);
    offset += bytes.length;
  };

  pushText("%PDF-1.4\n");

  objOffsets.push(offset);
  pushText("1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n");

  objOffsets.push(offset);
  pushText("2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n");

  objOffsets.push(offset);
  pushText(
    `3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageW} ${pageH}] ` +
      `/Resources << /XObject << /Im1 4 0 R >> >> /Contents 5 0 R >>\nendobj\n`
  );

  objOffsets.push(offset);
  pushText(
    `4 0 obj\n<< /Type /XObject /Subtype /Image /Width ${imgW} /Height ${imgH} ` +
      `/ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${imgBytes.length} >>\nstream\n`
  );
  pushBytes(imgBytes);
  pushText("\nendstream\nendobj\n");

  const contentStream = `q\n${drawW} 0 0 ${drawH} ${drawX} ${drawY} cm\n/Im1 Do\nQ\n`;
  objOffsets.push(offset);
  pushText(
    `5 0 obj\n<< /Length ${contentStream.length} >>\nstream\n${contentStream}endstream\nendobj\n`
  );

  const xrefStart = offset;
  pushText("xref\n0 6\n0000000000 65535 f \n");
  for (let i = 1; i <= 5; i++) {
    pushText(`${String(objOffsets[i]).padStart(10, "0")} 00000 n \n`);
  }
  pushText(`trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF`);

  const blob = new Blob(chunks as BlobPart[], { type: "application/pdf" });
  triggerBlobDownload(blob, `briefready-${workflow.category}-workflow.pdf`);
}
