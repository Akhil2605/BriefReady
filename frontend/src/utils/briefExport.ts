import type {
  AnalysisResult,
  ClientQuestion,
  DeliverableItem,
  ProjectBrief,
} from "../types/brief";
import { formatCompleteBrief } from "./formatters";

function triggerDownload(blob: Blob, filename: string): void {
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

function escapeXml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

// Precompute IEEE 802.3 CRC-32 lookup table for pure-JS ZIP (.docx) generation.
const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    crc = CRC_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

interface ZipEntry {
  name: string;
  data: Uint8Array;
}

/** Build a valid uncompressed (STORE) ZIP archive in browser memory cleanly. */
export function buildZipArchive(entries: ZipEntry[]): Uint8Array {
  const encoder = new TextEncoder();
  const localChunks: Uint8Array[] = [];
  const centralChunks: Uint8Array[] = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBytes = encoder.encode(entry.name);
    const data = entry.data;
    const sum = crc32(data);

    // Local file header (30 bytes + filename)
    const localHeader = new ArrayBuffer(30 + nameBytes.length);
    const lv = new DataView(localHeader);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(6, 0x0800, true); // UTF-8 flag
    lv.setUint16(8, 0, true); // STORE (no compression)
    lv.setUint16(10, 0, true);
    lv.setUint16(12, 0x5421, true);
    lv.setUint32(14, sum, true);
    lv.setUint32(18, data.length, true);
    lv.setUint32(22, data.length, true);
    lv.setUint16(26, nameBytes.length, true);
    lv.setUint16(28, 0, true);
    new Uint8Array(localHeader, 30).set(nameBytes);

    localChunks.push(new Uint8Array(localHeader), data);

    // Central directory header (46 bytes + filename)
    const cdHeader = new ArrayBuffer(46 + nameBytes.length);
    const cv = new DataView(cdHeader);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0x0800, true);
    cv.setUint16(10, 0, true);
    cv.setUint16(12, 0, true);
    cv.setUint16(14, 0x5421, true);
    cv.setUint32(16, sum, true);
    cv.setUint32(20, data.length, true);
    cv.setUint32(24, data.length, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint16(30, 0, true);
    cv.setUint16(32, 0, true);
    cv.setUint16(34, 0, true);
    cv.setUint16(36, 0, true);
    cv.setUint32(38, 0, true);
    cv.setUint32(42, offset, true);
    new Uint8Array(cdHeader, 46).set(nameBytes);
    centralChunks.push(new Uint8Array(cdHeader));

    offset += localHeader.byteLength + data.length;
  }

  const centralSize = centralChunks.reduce((acc, c) => acc + c.length, 0);
  const endRecord = new ArrayBuffer(22);
  const ev = new DataView(endRecord);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(4, 0, true);
  ev.setUint16(6, 0, true);
  ev.setUint16(8, entries.length, true);
  ev.setUint16(10, entries.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, offset, true);
  ev.setUint16(20, 0, true);

  const totalSize = offset + centralSize + 22;
  const output = new Uint8Array(totalSize);
  let cursor = 0;
  for (const chunk of localChunks) {
    output.set(chunk, cursor);
    cursor += chunk.length;
  }
  for (const chunk of centralChunks) {
    output.set(chunk, cursor);
    cursor += chunk.length;
  }
  output.set(new Uint8Array(endRecord), cursor);
  return output;
}

function paragraphXml(text: string, opts: { heading?: "title" | "h2"; bold?: boolean } = {}): string {
  const safe = escapeXml(text || "Not specified");
  if (opts.heading === "title") {
    return (
      `<w:p><w:pPr><w:spacing w:before="0" w:after="140"/></w:pPr>` +
      `<w:r><w:rPr><w:b/><w:color w:val="312E81"/><w:sz w:val="34"/></w:rPr>` +
      `<w:t xml:space="preserve">${safe}</w:t></w:r></w:p>`
    );
  }
  if (opts.heading === "h2") {
    return (
      `<w:p><w:pPr><w:spacing w:before="220" w:after="80"/></w:pPr>` +
      `<w:r><w:rPr><w:b/><w:color w:val="4338CA"/><w:sz w:val="24"/></w:rPr>` +
      `<w:t xml:space="preserve">${safe}</w:t></w:r></w:p>`
    );
  }
  return (
    `<w:p><w:pPr><w:spacing w:before="40" w:after="80"/></w:pPr>` +
    `<w:r>${opts.bold ? "<w:rPr><w:b/></w:rPr>" : ""}` +
    `<w:t xml:space="preserve">${safe}</w:t></w:r></w:p>`
  );
}

/** Generate valid Word OOXML (.docx) bytes directly on the client. */
export function buildBriefDocxBytes(
  analysis: AnalysisResult,
  brief: ProjectBrief,
  deliverables: DeliverableItem[],
  questions: ClientQuestion[]
): Uint8Array {
  const sectionsText = formatCompleteBrief(analysis, brief, deliverables, questions).split("\n");
  const bodyParagraphs: string[] = [];

  for (const line of sectionsText) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    if (trimmed.startsWith("# ")) {
      bodyParagraphs.push(paragraphXml(trimmed.slice(2), { heading: "title" }));
    } else if (trimmed.startsWith("## ")) {
      bodyParagraphs.push(paragraphXml(trimmed.slice(3), { heading: "h2" }));
    } else if (trimmed.startsWith("Project Type:")) {
      bodyParagraphs.push(paragraphXml(trimmed, { bold: true }));
    } else {
      bodyParagraphs.push(paragraphXml(trimmed));
    }
  }

  const documentXml =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">` +
    `<w:body>${bodyParagraphs.join("")}<w:sectPr/></w:body></w:document>`;

  const contentTypesXml =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
    `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>` +
    `<Default Extension="xml" ContentType="application/xml"/>` +
    `<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>` +
    `</Types>`;

  const relsXml =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
    `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>` +
    `</Relationships>`;

  const encoder = new TextEncoder();
  return buildZipArchive([
    { name: "[Content_Types].xml", data: encoder.encode(contentTypesXml) },
    { name: "_rels/.rels", data: encoder.encode(relsXml) },
    { name: "word/document.xml", data: encoder.encode(documentXml) },
  ]);
}

export function exportBriefDocx(
  analysis: AnalysisResult,
  brief: ProjectBrief,
  deliverables: DeliverableItem[],
  questions: ClientQuestion[]
): void {
  const bytes = buildBriefDocxBytes(analysis, brief, deliverables, questions);
  const copyBuffer = new Uint8Array(bytes.byteLength);
  copyBuffer.set(bytes);
  const blob = new Blob([copyBuffer.buffer], {
    type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  });
  triggerDownload(blob, "briefready-project-specification.docx");
}

function base64ToUint8Array(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function buildMultiPagePdfFromCanvases(canvases: HTMLCanvasElement[]): Uint8Array {
  const pageW = 595;
  const pageH = 842;
  const encoder = new TextEncoder();
  const chunks: Uint8Array[] = [];
  let offset = 0;
  const objOffsets: number[] = [0];

  const pushText = (t: string) => {
    const b = encoder.encode(t);
    chunks.push(b);
    offset += b.length;
  };
  const pushBytes = (b: Uint8Array) => {
    chunks.push(b);
    offset += b.length;
  };

  pushText("%PDF-1.4\n");

  const pageCount = canvases.length;
  const pageObjIds: number[] = [];
  for (let i = 0; i < pageCount; i++) {
    pageObjIds.push(3 + i * 3);
  }

  objOffsets.push(offset);
  pushText("1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n");

  objOffsets.push(offset);
  pushText(
    `2 0 obj\n<< /Type /Pages /Kids [${pageObjIds.map((id) => `${id} 0 R`).join(" ")}] /Count ${pageCount} >>\nendobj\n`
  );

  for (let i = 0; i < pageCount; i++) {
    const canvas = canvases[i];
    const dataUrl = canvas.toDataURL("image/jpeg", 0.92);
    const imgBytes = base64ToUint8Array(dataUrl.split(",")[1] ?? "");

    const pageId = 3 + i * 3;
    const contentId = pageId + 1;
    const imgId = pageId + 2;

    objOffsets.push(offset);
    pushText(
      `${pageId} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageW} ${pageH}] /Resources << /XObject << /Im${i} ${imgId} 0 R >> >> /Contents ${contentId} 0 R >>\nendobj\n`
    );

    const stream = `q\n${pageW} 0 0 ${pageH} 0 0 cm\n/Im${i} Do\nQ\n`;
    objOffsets.push(offset);
    pushText(
      `${contentId} 0 obj\n<< /Length ${stream.length} >>\nstream\n${stream}endstream\nendobj\n`
    );

    objOffsets.push(offset);
    pushText(
      `${imgId} 0 obj\n<< /Type /XObject /Subtype /Image /Width ${canvas.width} /Height ${canvas.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${imgBytes.length} >>\nstream\n`
    );
    pushBytes(imgBytes);
    pushText("\nendstream\nendobj\n");
  }

  const xrefOffset = offset;
  const totalObjs = objOffsets.length;
  pushText(`xref\n0 ${totalObjs}\n`);
  pushText("0000000000 65535 f \n");
  for (let i = 1; i < totalObjs; i++) {
    pushText(`${String(objOffsets[i]).padStart(10, "0")} 00000 n \n`);
  }
  pushText(
    `trailer\n<< /Size ${totalObjs} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF`
  );

  const out = new Uint8Array(offset);
  let ptr = 0;
  for (const c of chunks) {
    out.set(c, ptr);
    ptr += c.length;
  }
  return out;
}

function wrapCanvasText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  if (words.length === 0) return [""];
  const lines: string[] = [];
  let cur = words[0];
  for (let i = 1; i < words.length; i++) {
    const candidate = `${cur} ${words[i]}`;
    if (ctx.measureText(candidate).width <= maxWidth) {
      cur = candidate;
    } else {
      lines.push(cur);
      cur = words[i];
    }
  }
  lines.push(cur);
  return lines;
}

/** Render a multi-page clean specification PDF using palette tokens directly in browser Canvas. */
export function exportBriefPdf(
  analysis: AnalysisResult,
  brief: ProjectBrief,
  deliverables: DeliverableItem[],
  questions: ClientQuestion[]
): void {
  const W = 1190;
  const H = 1684;
  const margin = 84;
  const maxTextW = W - margin * 2;
  const styles = getComputedStyle(document.documentElement);
  const pureWhite = styles.getPropertyValue("--pure-white").trim() || "#ffffff";
  const primaryIndigo = styles.getPropertyValue("--primary-indigo").trim() || "#312e81";
  const royalIndigo = styles.getPropertyValue("--royal-indigo").trim() || "#4338ca";
  const darkText = styles.getPropertyValue("--dark-text").trim() || "#1e1b4b";
  const mutedText = styles.getPropertyValue("--color-ink-muted").trim() || "#524e7a";

  const canvases: HTMLCanvasElement[] = [];
  const createPage = (): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } => {
    const canvas = document.createElement("canvas");
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas context unavailable.");
    ctx.fillStyle = pureWhite;
    ctx.fillRect(0, 0, W, H);
    canvases.push(canvas);
    return { canvas, ctx };
  };

  let { ctx } = createPage();
  let y = 96;
  const ensureSpace = (needed: number) => {
    if (y + needed > H - 84) {
      ({ ctx } = createPage());
      y = 92;
    }
  };

  const lines = formatCompleteBrief(analysis, brief, deliverables, questions).split("\n");
  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed) {
      y += 14;
      continue;
    }
    if (trimmed.startsWith("# ")) {
      ctx.font = "700 34px system-ui, sans-serif";
      ctx.fillStyle = primaryIndigo;
      for (const wrapped of wrapCanvasText(ctx, trimmed.slice(2), maxTextW)) {
        ensureSpace(46);
        ctx.fillText(wrapped, margin, y);
        y += 44;
      }
      y += 8;
    } else if (trimmed.startsWith("## ")) {
      ensureSpace(64);
      y += 12;
      ctx.font = "700 22px system-ui, sans-serif";
      ctx.fillStyle = royalIndigo;
      for (const wrapped of wrapCanvasText(ctx, trimmed.slice(3), maxTextW)) {
        ensureSpace(32);
        ctx.fillText(wrapped, margin, y);
        y += 30;
      }
    } else if (trimmed.startsWith("Project Type:")) {
      ctx.font = "600 18px system-ui, sans-serif";
      ctx.fillStyle = mutedText;
      ensureSpace(30);
      ctx.fillText(trimmed, margin, y);
      y += 28;
    } else {
      ctx.font = "400 18px system-ui, sans-serif";
      ctx.fillStyle = darkText;
      for (const wrapped of wrapCanvasText(ctx, trimmed, maxTextW)) {
        ensureSpace(28);
        ctx.fillText(wrapped, margin, y);
        y += 26;
      }
    }
  }

  const pdfBytes = buildMultiPagePdfFromCanvases(canvases);
  const copyBuffer = new Uint8Array(pdfBytes.byteLength);
  copyBuffer.set(pdfBytes);
  const blob = new Blob([copyBuffer.buffer], { type: "application/pdf" });
  triggerDownload(blob, "briefready-project-specification.pdf");
}
