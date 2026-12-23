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

import { downloadPdfBytes } from "./annotations.js";

/**
 * Parse a human-readable page range expression such as "1-3, 5, 7-8"
 * into a deduplicated ordered array of 1-based page numbers.
 */
function parsePageRange(rangeStr, totalPages) {
  const result = [];
  const seen = new Set();
  const parts = String(rangeStr || "")
    .split(",")
    .map(s => s.trim())
    .filter(Boolean);

  for (const part of parts) {
    const match = /^(\d+)(?:\s*-\s*(\d+))?$/.exec(part);
    if (!match) {
      throw new Error(`รูปแบบช่วงหน้าไม่ถูกต้อง: "${part}" (ตัวอย่าง: 1-3, 5)`);
    }
    const start = Number.parseInt(match[1], 10);
    const end = match[2] ? Number.parseInt(match[2], 10) : start;
    if (start < 1 || end < 1 || start > totalPages || end > totalPages) {
      throw new Error(`เลขหน้าต้องอยู่ระหว่าง 1 ถึง ${totalPages}`);
    }
    const step = start <= end ? 1 : -1;
    for (let p = start; step > 0 ? p <= end : p >= end; p += step) {
      if (!seen.has(p)) {
        seen.add(p);
        result.push(p);
      }
    }
  }

  if (result.length === 0) {
    throw new Error("กรุณาระบุเลขหน้าที่ต้องการแยก (เช่น 1-3, 5)");
  }
  return result;
}

/**
 * Open the built-in PDF.js Thumbnail Views Manager so the user can drag to
 * reorder pages, delete pages, or merge another PDF file.
 */
function openPageOrganizer(app) {
  if (app.viewsManager) {
    app.viewsManager.open();
    return true;
  }
  const toggleBtn = document.getElementById("viewsManagerToggleButton");
  if (toggleBtn && toggleBtn.getAttribute("aria-expanded") !== "true") {
    toggleBtn.click();
    return true;
  }
  return false;
}

/**
 * Extract specific page numbers into a standalone PDF file using PDF.js 7.x's
 * native `pdfDocument.extractPages()` API.
 */
async function extractPagesByRange(app, rangeStr, { download = true } = {}) {
  if (!app.pdfDocument) {
    throw new Error("ยังไม่มีเอกสาร PDF ที่เปิดอยู่");
  }
  const pages = parsePageRange(rangeStr, app.pagesCount);
  const pageInfos = pages.map(pageNumber => ({
    document: null,
    pages: [pageNumber - 1],
  }));

  const bytes = await app.pdfDocument.extractPages(pageInfos, [0]);
  if (!bytes) {
    throw new Error("ไม่สามารถแยกหน้าเอกสารได้");
  }

  const baseName = (app._docFilename || "document.pdf").replace(/\.pdf$/i, "");
  const safeRange = rangeStr.replaceAll(/\s+/g, "").replaceAll(",", "_");
  const filename = `${baseName}-pages-${safeRange}.pdf`;
  if (download) {
    downloadPdfBytes(bytes, filename);
  }
  return { data: bytes, filename, pages };
}

export { extractPagesByRange, openPageOrganizer, parsePageRange };
