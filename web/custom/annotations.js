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

import { AnnotationEditorType } from "pdfjs-lib";

const EDITOR_MODE_MAP = Object.freeze({
  none: AnnotationEditorType.NONE,
  freetext: AnnotationEditorType.FREETEXT,
  highlight: AnnotationEditorType.HIGHLIGHT,
  ink: AnnotationEditorType.INK,
  stamp: AnnotationEditorType.STAMP,
  signature: AnnotationEditorType.SIGNATURE,
  comment: AnnotationEditorType.POPUP,
});

function getDefaultFilename(app) {
  const raw = app._docFilename || "document.pdf";
  return raw.toLowerCase().endsWith(".pdf") ? raw : `${raw}.pdf`;
}

async function exportDocumentData(app) {
  if (!app.pdfDocument) {
    throw new Error("ยังไม่มีเอกสาร PDF ที่เปิดอยู่");
  }

  // Commit any in-progress annotation/signature/stamp edits before saving.
  app.pdfViewer?._layerProperties?.annotationEditorUIManager?.endCurrentEditing?.();

  let data;
  if (app.pdfThumbnailViewer?.hasStructuralChanges?.()) {
    const { pageInfos, copyLevels } =
      app.pdfThumbnailViewer.getStructuralChanges();
    data = await app.pdfDocument.extractPages(pageInfos, copyLevels);
  } else {
    data = await app.pdfDocument.saveDocument();
  }
  const filename = getDefaultFilename(app);
  const annotationCount = app.pdfDocument.annotationStorage?.size || 0;

  return {
    data,
    filename,
    annotationCount,
  };
}

function downloadPdfBytes(bytes, filename = "document.pdf") {
  const blob = new Blob([bytes], { type: "application/pdf" });
  const blobUrl = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = blobUrl;
  anchor.download = filename;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(blobUrl), 10000);
}

function switchEditorMode(app, modeName) {
  const key = String(modeName || "none").toLowerCase();
  const mode = EDITOR_MODE_MAP[key];
  if (typeof mode !== "number") {
    return false;
  }
  app.eventBus.dispatch("switchannotationeditormode", {
    source: app,
    mode,
  });
  return true;
}

class AnnotationTracker {
  #app = null;

  #onChange = null;

  #isDirty = false;

  constructor(app, { onChange } = {}) {
    this.#app = app;
    this.#onChange = onChange;
    this.#bindEvents();
  }

  get isDirty() {
    return this.#isDirty;
  }

  markSaved() {
    this.#isDirty = false;
  }

  #bindEvents() {
    this.#app.eventBus.on("documentloaded", () => {
      this.#isDirty = false;
    });

    this.#app.eventBus.on("annotationeditorstateschanged", ({ details }) => {
      const hasChanges = Boolean(
        details?.hasSomethingToUndo ||
        (this.#app.pdfDocument?.annotationStorage?.size || 0) > 0
      );
      this.#isDirty = hasChanges;
      this.#onChange?.({
        isDirty: hasChanges,
        canUndo: Boolean(details?.hasSomethingToUndo),
        canRedo: Boolean(details?.hasSomethingToRedo),
        annotationCount: this.#app.pdfDocument?.annotationStorage?.size || 0,
      });
    });
  }
}

export {
  AnnotationTracker,
  downloadPdfBytes,
  exportDocumentData,
  switchEditorMode,
};
