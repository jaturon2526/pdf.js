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

const TOOLBAR_ELEMENT_MAP = Object.freeze({
  sidebar: ["viewsManagerToggleButton"],
  find: ["viewFindButton"],
  openFile: ["customOpenFileButton", "secondaryOpenFile"],
  closeFile: ["customCloseFileButton"],
  download: ["downloadButton", "secondaryDownload"],
  print: ["printButton", "secondaryPrint"],
  presentationMode: ["presentationMode"],
  secondaryToolbar: ["secondaryToolbarToggleButton"],
  editorComment: ["editorCommentButton"],
  editorSignature: ["editorSignatureButton"],
  editorHighlight: ["editorHighlightButton"],
  editorFreeText: ["editorFreeTextButton"],
  editorInk: ["editorInkButton"],
  editorStamp: ["editorStampButton"],
});

function createOpenSvgIcon() {
  const svgNS = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(svgNS, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("width", "16");
  svg.setAttribute("height", "16");
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "2");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  svg.setAttribute("aria-hidden", "true");

  const path = document.createElementNS(svgNS, "path");
  path.setAttribute(
    "d",
    "M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"
  );
  svg.append(path);
  return svg;
}

function createCloseSvgIcon() {
  const svgNS = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(svgNS, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("width", "16");
  svg.setAttribute("height", "16");
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "2");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  svg.setAttribute("aria-hidden", "true");

  const line1 = document.createElementNS(svgNS, "line");
  line1.setAttribute("x1", "18");
  line1.setAttribute("y1", "6");
  line1.setAttribute("x2", "6");
  line1.setAttribute("y2", "18");

  const line2 = document.createElementNS(svgNS, "line");
  line2.setAttribute("x1", "6");
  line2.setAttribute("y1", "6");
  line2.setAttribute("x2", "18");
  line2.setAttribute("y2", "18");

  svg.append(line1, line2);
  return svg;
}

function createSaveSvgIcon() {
  const svgNS = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(svgNS, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("width", "16");
  svg.setAttribute("height", "16");
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "2");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  svg.setAttribute("aria-hidden", "true");

  const path1 = document.createElementNS(svgNS, "path");
  path1.setAttribute(
    "d",
    "M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"
  );
  const poly1 = document.createElementNS(svgNS, "polyline");
  poly1.setAttribute("points", "17 21 17 13 7 13 7 21");
  const poly2 = document.createElementNS(svgNS, "polyline");
  poly2.setAttribute("points", "7 3 7 8 15 8");

  svg.append(path1, poly1, poly2);
  return svg;
}

class ToolbarController {
  #onSaveClick = null;

  #onCloseFileClick = null;

  #closeFileButton = null;

  #saveButton = null;

  #brandBadge = null;

  #toastEl = null;

  #toastTimer = null;

  #emptyStateEl = null;

  constructor({ onSaveClick, onCloseFileClick } = {}) {
    this.#onSaveClick = onSaveClick;
    this.#onCloseFileClick = onCloseFileClick;
    this.#injectCustomSaveButton();
    this.#injectCustomCloseButton();
    this.#injectCustomOpenButton();
    this.#injectToastContainer();
  }

  setDocumentOpenState(isOpen) {
    if (this.#closeFileButton) {
      this.#closeFileButton.hidden = !isOpen;
    }
  }

  applyTheme({ theme, accentColor, brandTitle } = {}) {
    const root = document.documentElement;
    if (theme === "light" || theme === "dark" || theme === "auto") {
      root.dataset.customTheme = theme;
    }
    if (accentColor && typeof accentColor === "string") {
      root.style.setProperty("--custom-accent-color", accentColor);
    }
    if (typeof brandTitle === "string") {
      this.#setBrandTitle(brandTitle);
    }
  }

  applyToolbarConfig(toolbarConfig = {}) {
    for (const [key, ids] of Object.entries(TOOLBAR_ELEMENT_MAP)) {
      if (typeof toolbarConfig[key] !== "boolean") {
        continue;
      }
      for (const id of ids) {
        const el = document.getElementById(id);
        if (el) {
          el.classList.toggle("custom-toolbar-hidden", !toolbarConfig[key]);
        }
      }
    }

    if (typeof toolbarConfig.showCustomSave === "boolean" && this.#saveButton) {
      this.#saveButton.hidden = !toolbarConfig.showCustomSave;
    }

    if (typeof toolbarConfig.saveLabel === "string" && this.#saveButton) {
      const labelEl = this.#saveButton.querySelector(
        ".custom-save-button-label"
      );
      if (labelEl) {
        labelEl.textContent = toolbarConfig.saveLabel;
      }
    }
  }

  setDirtyState(isDirty) {
    if (!this.#saveButton) {
      return;
    }
    this.#saveButton.classList.toggle("is-dirty", Boolean(isDirty));
  }

  setSavingState(isSaving) {
    if (!this.#saveButton) {
      return;
    }
    this.#saveButton.disabled = Boolean(isSaving);
    this.#saveButton.classList.toggle("is-saving", Boolean(isSaving));
  }

  showToast(message, type = "info") {
    if (!this.#toastEl || !message) {
      return;
    }
    this.#toastEl.textContent = message;
    this.#toastEl.dataset.type = type;
    this.#toastEl.classList.add("is-visible");

    if (this.#toastTimer) {
      clearTimeout(this.#toastTimer);
    }
    this.#toastTimer = setTimeout(() => {
      this.#toastEl?.classList.remove("is-visible");
    }, 2800);
  }

  showEmptyState({ onOpenTools } = {}) {
    if (this.#emptyStateEl) {
      this.#emptyStateEl.hidden = false;
      return;
    }
    const container =
      document.getElementById("viewerContainer") || document.body;

    const overlay = document.createElement("div");
    overlay.id = "customEmptyState";
    overlay.className = "custom-empty-state";

    const card = document.createElement("div");
    card.className = "custom-empty-card";

    const title = document.createElement("h2");
    title.className = "custom-empty-title";
    title.textContent = "เปิดไฟล์ PDF เพื่อเริ่มต้นใช้งาน";

    const desc = document.createElement("p");
    desc.className = "custom-empty-desc";
    desc.textContent =
      "คลิกปุ่มด้านล่างเพื่อเลือกไฟล์จากเครื่อง หรือลากไฟล์ .pdf มาวางบนหน้านี้ได้ทันที (ทำงานบนเบราว์เซอร์ 100%)";

    const actions = document.createElement("div");
    actions.className = "custom-empty-actions";

    const openBtn = document.createElement("label");
    openBtn.htmlFor = "customFileInput";
    openBtn.setAttribute("role", "button");
    openBtn.tabIndex = 0;
    openBtn.className = "custom-action-btn is-primary custom-empty-btn";
    openBtn.textContent = "เลือกไฟล์ PDF จากเครื่อง";

    const toolsBtn = document.createElement("button");
    toolsBtn.type = "button";
    toolsBtn.className = "custom-action-btn custom-empty-btn";
    toolsBtn.textContent = "แปลงรูปเป็น PDF / เครื่องมือเสริม";
    toolsBtn.addEventListener("click", () => {
      onOpenTools?.();
    });

    actions.append(openBtn, toolsBtn);
    card.append(title, desc, actions);
    overlay.append(card);
    container.append(overlay);
    this.#emptyStateEl = overlay;
  }

  hideEmptyState() {
    if (this.#emptyStateEl) {
      this.#emptyStateEl.hidden = true;
    }
  }

  #setBrandTitle(title) {
    const trimmed = title.trim();
    if (!trimmed) {
      this.#brandBadge?.remove();
      this.#brandBadge = null;
      return;
    }

    if (!this.#brandBadge) {
      const leftToolbar = document.getElementById("toolbarViewerLeft");
      if (!leftToolbar) {
        return;
      }
      this.#brandBadge = document.createElement("span");
      this.#brandBadge.id = "customBrandBadge";
      this.#brandBadge.className = "custom-brand-badge";
      leftToolbar.prepend(this.#brandBadge);
    }
    this.#brandBadge.textContent = trimmed;
  }

  #injectCustomOpenButton() {
    const rightToolbar = document.getElementById("toolbarViewerRight");
    if (!rightToolbar || document.getElementById("customOpenFileButton")) {
      return;
    }

    const button = document.createElement("label");
    button.id = "customOpenFileButton";
    button.htmlFor = "customFileInput";
    button.setAttribute("role", "button");
    button.tabIndex = 0;
    button.className = "toolbarButton custom-open-button";
    button.title = "เปิดไฟล์ PDF จากเครื่อง";

    const label = document.createElement("span");
    label.className = "custom-open-button-label";
    label.textContent = "เปิดไฟล์";

    button.append(createOpenSvgIcon(), label);

    const anchor =
      document.getElementById("customCloseFileButton") ||
      document.getElementById("customSaveButton");
    if (anchor && anchor.parentElement === rightToolbar) {
      anchor.before(button);
    } else {
      rightToolbar.prepend(button);
    }
  }

  #injectCustomCloseButton() {
    const rightToolbar = document.getElementById("toolbarViewerRight");
    if (!rightToolbar || document.getElementById("customCloseFileButton")) {
      return;
    }

    const button = document.createElement("button");
    button.id = "customCloseFileButton";
    button.type = "button";
    button.hidden = true;
    button.className = "toolbarButton custom-close-button";
    button.title = "ปิดเอกสารปัจจุบัน";

    const label = document.createElement("span");
    label.className = "custom-close-button-label";
    label.textContent = "ปิดไฟล์";

    button.append(createCloseSvgIcon(), label);
    button.addEventListener("click", () => {
      this.#onCloseFileClick?.();
    });

    const anchor = document.getElementById("customSaveButton");
    if (anchor && anchor.parentElement === rightToolbar) {
      anchor.before(button);
    } else {
      rightToolbar.prepend(button);
    }
    this.#closeFileButton = button;
  }

  #injectCustomSaveButton() {
    const rightToolbar = document.getElementById("toolbarViewerRight");
    if (!rightToolbar || document.getElementById("customSaveButton")) {
      return;
    }

    const button = document.createElement("button");
    button.id = "customSaveButton";
    button.type = "button";
    button.className = "toolbarButton custom-save-button";
    button.title = "บันทึกเอกสารพร้อมคำอธิบายประกอบ/ลายเซ็น (ทำงานบนเบราว์เซอร์)";

    const icon = createSaveSvgIcon();
    const label = document.createElement("span");
    label.className = "custom-save-button-label";
    label.textContent = "บันทึกเอกสาร";

    button.append(icon, label);
    button.addEventListener("click", () => {
      this.#onSaveClick?.();
    });

    const printOrDownload =
      document.getElementById("printButton") ||
      document.getElementById("downloadButton");
    if (printOrDownload && printOrDownload.parentElement === rightToolbar) {
      printOrDownload.before(button);
    } else {
      rightToolbar.prepend(button);
    }
    this.#saveButton = button;
  }

  #injectToastContainer() {
    if (document.getElementById("customViewerToast")) {
      this.#toastEl = document.getElementById("customViewerToast");
      return;
    }
    const toast = document.createElement("div");
    toast.id = "customViewerToast";
    toast.className = "custom-viewer-toast";
    toast.setAttribute("role", "status");
    toast.setAttribute("aria-live", "polite");
    document.body.append(toast);
    this.#toastEl = toast;
  }
}

export { ToolbarController };
