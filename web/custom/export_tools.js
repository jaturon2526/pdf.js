/* Copyright 2026 Mozilla Foundation
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *     http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */

import { AnnotationMode } from "pdfjs-lib";
import { downloadPdfBytes } from "./annotations.js";

function triggerBlobDownload(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

function getBaseName(app) {
  const raw = app._docFilename || "document.pdf";
  return raw.replace(/\.pdf$/i, "");
}

/**
 * Draw watermark directly onto a 2D canvas context (used for permanently
 * embedded watermark in exported PDF / PNG images).
 */
function drawWatermarkOnCanvas(ctx, width, height, watermarkOpts) {
  if (!watermarkOpts?.text) {
    return;
  }
  const lines = [watermarkOpts.text];
  if (watermarkOpts.subtext) {
    lines.push(watermarkOpts.subtext);
  }
  if (watermarkOpts.includeTimestamp) {
    lines.push(
      new Date().toLocaleString("th-TH", {
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
      })
    );
  }

  const angleRad = ((Number(watermarkOpts.angle) || -32) * Math.PI) / 180;
  const scaleFactor = Math.max(1, width / 612);
  const fontSize = Math.round(
    (Number(watermarkOpts.fontSize) || 26) * scaleFactor
  );
  const lineGap = Math.round(fontSize * 1.35);

  ctx.save();
  ctx.fillStyle = watermarkOpts.color || "rgb(180 30 30 / 0.18)";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";

  const drawBlock = (cx, cy) => {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(angleRad);
    const startY = -((lines.length - 1) * lineGap) / 2;
    for (let i = 0; i < lines.length; i++) {
      const size =
        i === 0 ? fontSize : Math.max(12, Math.round(fontSize * 0.62));
      const weight = i === 0 ? "600" : "400";
      ctx.font = `${weight} ${size}px "Sarabun", "Noto Sans Thai", system-ui, sans-serif`;
      ctx.fillText(lines[i], 0, startY + i * lineGap);
    }
    ctx.restore();
  };

  if (watermarkOpts.tiled !== false) {
    const gapX = Math.max(160, (watermarkOpts.gapX || 240) * scaleFactor);
    const gapY = Math.max(120, (watermarkOpts.gapY || 170) * scaleFactor);
    for (let y = gapY / 2; y < height + gapY; y += gapY) {
      for (let x = gapX / 2; x < width + gapX; x += gapX) {
        drawBlock(x, y);
      }
    }
  } else {
    drawBlock(width / 2, height / 2);
  }
  ctx.restore();
}

function drawPageNumberFooter(ctx, width, height, pageNum, totalPages) {
  const scaleFactor = Math.max(1, width / 612);
  const fontSize = Math.round(11 * scaleFactor);
  ctx.save();
  ctx.fillStyle = "rgb(55 65 81 / 0.85)";
  ctx.font = `500 ${fontSize}px "Sarabun", "Noto Sans Thai", system-ui, sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "bottom";
  ctx.fillText(
    `หน้า ${pageNum} / ${totalPages}`,
    width / 2,
    height - Math.round(14 * scaleFactor)
  );
  ctx.restore();
}

/**
 * Render a single PDF page (including annotations) to an offscreen canvas.
 */
async function renderPageToCanvas(
  app,
  pageNumber,
  { scale = 2, watermark = null, addPageNumber = false, totalPages = 1 } = {}
) {
  const page = await app.pdfDocument.getPage(pageNumber);
  const viewport = page.getViewport({ scale });
  const canvas = document.createElement("canvas");
  canvas.width = Math.floor(viewport.width);
  canvas.height = Math.floor(viewport.height);
  const ctx = canvas.getContext("2d");

  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  await page.render({
    canvasContext: ctx,
    viewport,
    annotationMode: AnnotationMode.ENABLE_STORAGE,
    annotationStorage: app.pdfDocument.annotationStorage,
  }).promise;

  if (watermark?.text) {
    drawWatermarkOnCanvas(ctx, canvas.width, canvas.height, watermark);
  }
  if (addPageNumber) {
    drawPageNumberFooter(
      ctx,
      canvas.width,
      canvas.height,
      pageNumber,
      totalPages
    );
  }

  return {
    canvas,
    widthPt: viewport.width / scale,
    heightPt: viewport.height / scale,
  };
}

/**
 * Export the currently viewed page as PNG or JPEG.
 */
async function exportCurrentPageImage(
  app,
  { format = "png", scale = 2, quality = 0.92, watermark = null } = {}
) {
  if (!app.pdfDocument) {
    throw new Error("ยังไม่มีเอกสาร PDF ที่เปิดอยู่");
  }
  const pageNumber = app.page || 1;
  const mime =
    format === "jpeg" || format === "jpg" ? "image/jpeg" : "image/png";
  const ext = mime === "image/jpeg" ? "jpg" : "png";

  const { canvas } = await renderPageToCanvas(app, pageNumber, {
    scale,
    watermark,
  });

  const blob = await new Promise((resolve, reject) => {
    canvas.toBlob(
      b => (b ? resolve(b) : reject(new Error("ไม่สามารถสร้างรูปภาพได้"))),
      mime,
      quality
    );
  });

  const filename = `${getBaseName(app)}-page-${pageNumber}.${ext}`;
  triggerBlobDownload(blob, filename);
  return { filename, pageNumber, byteLength: blob.size };
}

/**
 * Pure-JS zero-dependency builder that packs JPEG page images into a valid
 * multi-page PDF 1.4 binary (Uint8Array).
 */
function buildPdfFromJpegPages(pages) {
  const encoder = new TextEncoder();
  const chunks = [];
  const offsets = [0];
  let byteOffset = 0;

  const pushBytes = bytes => {
    chunks.push(bytes);
    byteOffset += bytes.byteLength;
  };
  const pushStr = str => pushBytes(encoder.encode(str));

  pushStr("%PDF-1.4\n%\xFF\xFF\xFF\xFF\n");

  const pageCount = pages.length;
  // Object IDs: 1 = Catalog, 2 = Pages, then per page: [Page, Content, Image]
  const pageIds = [];
  for (let i = 0; i < pageCount; i++) {
    pageIds.push(3 + i * 3);
  }

  // 1: Catalog
  offsets.push(byteOffset);
  pushStr("1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n");

  // 2: Pages
  offsets.push(byteOffset);
  pushStr(
    `2 0 obj\n<< /Type /Pages /Kids [${pageIds.map(id => `${id} 0 R`).join(" ")}] /Count ${pageCount} >>\nendobj\n`
  );

  for (let i = 0; i < pageCount; i++) {
    const { jpegBytes, pixelWidth, pixelHeight, widthPt, heightPt } = pages[i];
    const pageObjId = 3 + i * 3;
    const contentObjId = pageObjId + 1;
    const imageObjId = pageObjId + 2;

    const wPt = Number(widthPt.toFixed(2));
    const hPt = Number(heightPt.toFixed(2));

    // Page object
    offsets.push(byteOffset);
    pushStr(
      `${pageObjId} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${wPt} ${hPt}] /Resources << /XObject << /Im0 ${imageObjId} 0 R >> >> /Contents ${contentObjId} 0 R >>\nendobj\n`
    );

    // Content stream
    const contentStream = `q\n${wPt} 0 0 ${hPt} 0 0 cm\n/Im0 Do\nQ\n`;
    const contentBytes = encoder.encode(contentStream);
    offsets.push(byteOffset);
    pushStr(
      `${contentObjId} 0 obj\n<< /Length ${contentBytes.byteLength} >>\nstream\n`
    );
    pushBytes(contentBytes);
    pushStr("\nendstream\nendobj\n");

    // JPEG Image XObject
    offsets.push(byteOffset);
    pushStr(
      `${imageObjId} 0 obj\n<< /Type /XObject /Subtype /Image /Width ${pixelWidth} /Height ${pixelHeight} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpegBytes.byteLength} >>\nstream\n`
    );
    pushBytes(jpegBytes);
    pushStr("\nendstream\nendobj\n");
  }

  const xrefOffset = byteOffset;
  const totalObjects = offsets.length;
  pushStr(`xref\n0 ${totalObjects}\n`);
  pushStr("0000000000 65535 f \n");
  for (let i = 1; i < totalObjects; i++) {
    pushStr(`${String(offsets[i]).padStart(10, "0")} 00000 n \n`);
  }
  pushStr(
    `trailer\n<< /Size ${totalObjects} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`
  );

  const output = new Uint8Array(byteOffset);
  let pos = 0;
  for (const chunk of chunks) {
    output.set(chunk, pos);
    pos += chunk.byteLength;
  }
  return output;
}

async function canvasToJpegBytes(canvas, quality = 0.88) {
  const blob = await new Promise((resolve, reject) => {
    canvas.toBlob(
      b => (b ? resolve(b) : reject(new Error("ไม่สามารถแปลงหน้าเป็นภาพได้"))),
      "image/jpeg",
      quality
    );
  });
  return new Uint8Array(await blob.arrayBuffer());
}

/**
 * Export a flattened PDF with watermark & optional page numbers permanently
 * burned into every page (also flattens annotations & prevents text copying).
 */
async function exportFlattenedPdf(
  app,
  {
    scale = 1.6,
    quality = 0.86,
    watermark = null,
    addPageNumber = false,
    onProgress = null,
    download = true,
  } = {}
) {
  if (!app.pdfDocument) {
    throw new Error("ยังไม่มีเอกสาร PDF ที่เปิดอยู่");
  }
  app.pdfViewer?._layerProperties?.annotationEditorUIManager?.endCurrentEditing?.();

  const totalPages = app.pagesCount;
  const renderedPages = [];
  for (let p = 1; p <= totalPages; p++) {
    onProgress?.(p, totalPages);
    const { canvas, widthPt, heightPt } = await renderPageToCanvas(app, p, {
      scale,
      watermark,
      addPageNumber,
      totalPages,
    });
    const jpegBytes = await canvasToJpegBytes(canvas, quality);
    renderedPages.push({
      jpegBytes,
      pixelWidth: canvas.width,
      pixelHeight: canvas.height,
      widthPt,
      heightPt,
    });
    canvas.width = 0;
    canvas.height = 0;
  }

  const pdfBytes = buildPdfFromJpegPages(renderedPages);
  const suffix = watermark?.text ? "-watermarked" : "-flattened";
  const filename = `${getBaseName(app)}${suffix}.pdf`;
  if (download) {
    downloadPdfBytes(pdfBytes, filename);
  }
  return { data: pdfBytes, filename, totalPages };
}

/**
 * Convert multiple local image files (PNG/JPG/WebP) into a PDF Uint8Array.
 */
async function buildPdfFromImageFiles(files) {
  const pages = [];
  for (const file of files) {
    const bitmap = await createImageBitmap(file);
    const canvas = document.createElement("canvas");
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(bitmap, 0, 0);
    bitmap.close();

    // Scale page points to A4-friendly max width (595pt), keeping aspect ratio.
    const maxW = 595;
    const ratio = bitmap.width > maxW ? maxW / bitmap.width : 1;
    const widthPt = Math.max(72, bitmap.width * ratio);
    const heightPt = Math.max(72, bitmap.height * ratio);

    const jpegBytes = await canvasToJpegBytes(canvas, 0.9);
    pages.push({
      jpegBytes,
      pixelWidth: canvas.width,
      pixelHeight: canvas.height,
      widthPt,
      heightPt,
    });
    canvas.width = 0;
    canvas.height = 0;
  }

  return buildPdfFromJpegPages(pages);
}

/**
 * Extract text from current page or all pages.
 */
async function extractDocumentText(app, { scope = "current" } = {}) {
  if (!app.pdfDocument) {
    throw new Error("ยังไม่มีเอกสาร PDF ที่เปิดอยู่");
  }
  const start = scope === "all" ? 1 : app.page || 1;
  const end = scope === "all" ? app.pagesCount : start;
  const sections = [];

  for (let p = start; p <= end; p++) {
    const page = await app.pdfDocument.getPage(p);
    const textContent = await page.getTextContent();
    const lines = [];
    let currentLine = "";
    for (const item of textContent.items) {
      if ("str" in item) {
        currentLine += item.str;
        if (item.hasEOL) {
          lines.push(currentLine.trimEnd());
          currentLine = "";
        }
      }
    }
    if (currentLine.trim()) {
      lines.push(currentLine.trimEnd());
    }
    const pageText = lines.join("\n").trim();
    sections.push(scope === "all" ? `--- หน้า ${p} ---\n${pageText}` : pageText);
  }

  const text = sections.join("\n\n");
  return {
    text,
    charCount: text.length,
    pageRange: start === end ? `${start}` : `${start}-${end}`,
  };
}

function downloadTextFile(text, filename, mime = "text/plain;charset=utf-8") {
  const blob = new Blob([text], { type: mime });
  triggerBlobDownload(blob, filename);
}

/**
 * Export & Import AcroForm field values as JSON.
 */
function exportFormValuesJson(app) {
  if (!app.pdfDocument) {
    throw new Error("ยังไม่มีเอกสาร PDF ที่เปิดอยู่");
  }
  const storage = app.pdfDocument.annotationStorage;
  const fields = {};
  if (storage) {
    for (const [key, val] of storage) {
      // Skip annotation editor class instances; keep serializable form values.
      if (val && typeof val === "object" && !val.serialize) {
        fields[key] = val;
      }
    }
  }
  const payload = {
    filename: app._docFilename || "document.pdf",
    exportedAt: new Date().toISOString(),
    fields,
  };
  const json = JSON.stringify(payload, null, 2);
  const filename = `${getBaseName(app)}-form-data.json`;
  downloadTextFile(json, filename, "application/json;charset=utf-8");
  return { filename, fieldCount: Object.keys(fields).length };
}

function importFormValuesJson(app, jsonText) {
  if (!app.pdfDocument) {
    throw new Error("ยังไม่มีเอกสาร PDF ที่เปิดอยู่");
  }
  const parsed = JSON.parse(jsonText);
  const fields =
    parsed?.fields && typeof parsed.fields === "object"
      ? parsed.fields
      : parsed;
  if (!fields || typeof fields !== "object") {
    throw new Error("รูปแบบไฟล์ JSON ไม่ถูกต้อง");
  }
  const storage = app.pdfDocument.annotationStorage;
  let count = 0;
  for (const [key, val] of Object.entries(fields)) {
    if (val && typeof val === "object") {
      storage.setValue(key, val);
      count++;
    }
  }
  // Force re-render of visible pages so updated form values appear immediately.
  app.pdfViewer?.refresh();
  return { importedCount: count };
}

/**
 * Web Speech API Read Aloud controller for current page.
 */
class SpeechReader {
  #app = null;

  #speaking = false;

  constructor(app) {
    this.#app = app;
  }

  get isSupported() {
    return typeof window !== "undefined" && "speechSynthesis" in window;
  }

  get isSpeaking() {
    return this.#speaking;
  }

  async speakCurrentPage({ rate = 1 } = {}) {
    if (!this.isSupported) {
      throw new Error("เบราว์เซอร์นี้ไม่รองรับการอ่านออกเสียง");
    }
    this.stop();
    const { text } = await extractDocumentText(this.#app, { scope: "current" });
    if (!text.trim()) {
      throw new Error("ไม่พบข้อความในหน้านี้สำหรับอ่านออกเสียง");
    }
    const utterance = new SpeechSynthesisUtterance(text);
    const hasThai = /[\u0E00-\u0E7F]/.test(text);
    utterance.lang = hasThai ? "th-TH" : "en-US";
    utterance.rate = Number(rate) || 1;
    this.#speaking = true;
    utterance.onend = () => {
      this.#speaking = false;
    };
    utterance.onerror = () => {
      this.#speaking = false;
    };
    window.speechSynthesis.speak(utterance);
    return { lang: utterance.lang, charCount: text.length };
  }

  stop() {
    if (this.isSupported) {
      window.speechSynthesis.cancel();
    }
    this.#speaking = false;
  }
}

export {
  buildPdfFromImageFiles,
  downloadTextFile,
  exportCurrentPageImage,
  exportFlattenedPdf,
  exportFormValuesJson,
  extractDocumentText,
  importFormValuesJson,
  SpeechReader,
};
