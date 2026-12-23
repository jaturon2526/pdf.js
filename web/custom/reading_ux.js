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

import { MathClamp } from "pdfjs-lib";

const BOOKMARK_STORAGE_PREFIX = "pdfjs.custom.bookmarks.";
const LAST_PAGE_STORAGE_PREFIX = "pdfjs.custom.lastpage.";

const PRESET_MODES = Object.freeze({
  full: {
    label: "ครบทุกเครื่องมือ",
    toolbar: {
      sidebar: true,
      find: true,
      openFile: true,
      download: true,
      print: true,
      presentationMode: true,
      editorComment: true,
      editorSignature: true,
      editorHighlight: true,
      editorFreeText: true,
      editorInk: true,
      editorStamp: true,
      showCustomSave: true,
    },
  },
  reader: {
    label: "โหมดอ่านอย่างเดียว",
    toolbar: {
      sidebar: true,
      find: true,
      openFile: true,
      download: true,
      print: true,
      presentationMode: true,
      editorComment: false,
      editorSignature: false,
      editorHighlight: false,
      editorFreeText: false,
      editorInk: false,
      editorStamp: false,
      showCustomSave: false,
    },
  },
  reviewer: {
    label: "โหมดตรวจงาน/คอมเมนต์",
    toolbar: {
      sidebar: true,
      find: true,
      openFile: true,
      download: true,
      print: true,
      presentationMode: false,
      editorComment: true,
      editorSignature: false,
      editorHighlight: true,
      editorFreeText: true,
      editorInk: true,
      editorStamp: true,
      showCustomSave: true,
    },
  },
  signer: {
    label: "โหมดเซ็นเอกสาร",
    toolbar: {
      sidebar: true,
      find: false,
      openFile: true,
      download: true,
      print: true,
      presentationMode: false,
      editorComment: false,
      editorSignature: true,
      editorHighlight: false,
      editorFreeText: true,
      editorInk: false,
      editorStamp: true,
      showCustomSave: true,
    },
  },
});

const VALID_PAPER_MODES = new Set([
  "normal",
  "dark-paper",
  "sepia",
  "high-contrast",
]);

class ReadingUxController {
  #app = null;

  #toolbar = null;

  #progressBar = null;

  #paperMode = "normal";

  #presetMode = "full";

  #onBookmarksChange = null;

  constructor(app, { toolbar, onBookmarksChange } = {}) {
    this.#app = app;
    this.#toolbar = toolbar;
    this.#onBookmarksChange = onBookmarksChange;
    this.#injectProgressBar();
    this.#bindEvents();
  }

  get paperMode() {
    return this.#paperMode;
  }

  get presetMode() {
    return this.#presetMode;
  }

  setPaperMode(mode) {
    const next = VALID_PAPER_MODES.has(mode) ? mode : "normal";
    this.#paperMode = next;
    document.documentElement.dataset.customPaperMode = next;
    return next;
  }

  setPresetMode(modeName) {
    const preset = PRESET_MODES[modeName];
    if (!preset) {
      return false;
    }
    this.#presetMode = modeName;
    this.#toolbar?.applyToolbarConfig(preset.toolbar);
    return true;
  }

  #getDocKey() {
    const fp = this.#app.pdfDocument?.fingerprints?.[0];
    return fp || this.#app._docFilename || "default";
  }

  getBookmarks() {
    try {
      const raw = localStorage.getItem(
        BOOKMARK_STORAGE_PREFIX + this.#getDocKey()
      );
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  addBookmark(label = "") {
    const page = this.#app.page || 1;
    const bookmarks = this.getBookmarks();
    const existingIndex = bookmarks.findIndex(b => b.page === page);
    const entry = {
      page,
      label: label.trim() || `หน้า ${page}`,
      createdAt: Date.now(),
    };
    if (existingIndex >= 0) {
      bookmarks[existingIndex] = entry;
    } else {
      bookmarks.push(entry);
      bookmarks.sort((a, b) => a.page - b.page);
    }
    this.#saveBookmarks(bookmarks);
    return bookmarks;
  }

  removeBookmark(page) {
    const bookmarks = this.getBookmarks().filter(b => b.page !== page);
    this.#saveBookmarks(bookmarks);
    return bookmarks;
  }

  goToBookmark(page) {
    if (page >= 1 && page <= this.#app.pagesCount) {
      this.#app.page = page;
    }
  }

  #saveBookmarks(bookmarks) {
    try {
      localStorage.setItem(
        BOOKMARK_STORAGE_PREFIX + this.#getDocKey(),
        JSON.stringify(bookmarks)
      );
    } catch {}
    this.#onBookmarksChange?.(bookmarks);
  }

  #saveLastPage(pageNumber) {
    if (!this.#app.pdfDocument || !pageNumber) {
      return;
    }
    try {
      localStorage.setItem(
        LAST_PAGE_STORAGE_PREFIX + this.#getDocKey(),
        String(pageNumber)
      );
    } catch {}
  }

  #restoreLastPage() {
    try {
      const saved = Number.parseInt(
        localStorage.getItem(LAST_PAGE_STORAGE_PREFIX + this.#getDocKey()) ||
          "",
        10
      );
      if (
        saved > 1 &&
        saved <= this.#app.pagesCount &&
        !this.#app.initialBookmark
      ) {
        this.#app.page = saved;
      }
    } catch {}
  }

  #injectProgressBar() {
    if (document.getElementById("customReadingProgress")) {
      this.#progressBar = document.getElementById("customReadingProgress");
      return;
    }
    const bar = document.createElement("div");
    bar.id = "customReadingProgress";
    bar.className = "custom-reading-progress";
    bar.setAttribute("aria-hidden", "true");
    const fill = document.createElement("div");
    fill.className = "custom-reading-progress-fill";
    bar.append(fill);

    const toolbarContainer = document.getElementById("toolbarContainer");
    if (toolbarContainer) {
      toolbarContainer.append(bar);
    } else {
      document.body.append(bar);
    }
    this.#progressBar = bar;
  }

  #updateProgress(pageNumber, totalPages) {
    const fill = this.#progressBar?.firstElementChild;
    if (!fill || !totalPages) {
      return;
    }
    const pct = MathClamp(0, (pageNumber / totalPages) * 100, 100);
    fill.style.width = `${pct.toFixed(1)}%`;
  }

  #bindEvents() {
    this.#app.eventBus.on("documentloaded", () => {
      this.#updateProgress(this.#app.page || 1, this.#app.pagesCount || 1);
      this.#onBookmarksChange?.(this.getBookmarks());
    });

    this.#app.eventBus.on("pagesloaded", () => {
      this.#restoreLastPage();
      this.#updateProgress(this.#app.page || 1, this.#app.pagesCount || 1);
    });

    this.#app.eventBus.on("pagechanging", ({ pageNumber }) => {
      this.#updateProgress(pageNumber, this.#app.pagesCount || 1);
      this.#saveLastPage(pageNumber);
    });
  }
}

export { PRESET_MODES, ReadingUxController };
