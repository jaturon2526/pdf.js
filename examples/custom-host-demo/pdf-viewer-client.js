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

const PROTOCOL_SOURCE = "pdfjs-custom-viewer";

class PDFViewerClient {
  #iframe = null;

  #targetOrigin = "*";

  #listeners = new Map();

  #pending = new Map();

  #requestCounter = 0;

  #ready = false;

  #boundOnMessage = null;

  constructor(iframe, { targetOrigin = "*" } = {}) {
    if (!iframe) {
      throw new Error("PDFViewerClient requires an iframe element.");
    }
    this.#iframe = iframe;
    this.#targetOrigin = targetOrigin;
    this.#boundOnMessage = this.#onMessage.bind(this);
    window.addEventListener("message", this.#boundOnMessage);
  }

  get isReady() {
    return this.#ready;
  }

  destroy() {
    window.removeEventListener("message", this.#boundOnMessage);
    this.#listeners.clear();
    for (const { reject } of this.#pending.values()) {
      reject(new Error("PDFViewerClient destroyed"));
    }
    this.#pending.clear();
  }

  on(eventName, callback) {
    if (!this.#listeners.has(eventName)) {
      this.#listeners.set(eventName, new Set());
    }
    this.#listeners.get(eventName).add(callback);
    return () => this.#listeners.get(eventName)?.delete(callback);
  }

  send(type, payload = {}, transfer = []) {
    const contentWindow = this.#iframe.contentWindow;
    if (!contentWindow) {
      return Promise.reject(new Error("Viewer iframe is not mounted."));
    }
    const requestId = `req_${++this.#requestCounter}`;
    return new Promise((resolve, reject) => {
      this.#pending.set(requestId, { resolve, reject });
      contentWindow.postMessage(
        { type, payload, requestId },
        this.#targetOrigin,
        transfer
      );
    });
  }

  initConfig(config) {
    return this.send("INIT_CONFIG", config);
  }

  loadUrl(url, options = {}) {
    return this.send("LOAD_PDF", { url, ...options });
  }

  closeDocument(options = {}) {
    return this.send("CLOSE_DOCUMENT", options);
  }

  async loadFile(file, options = {}) {
    const buffer = await file.arrayBuffer();
    return this.send(
      "LOAD_PDF",
      {
        data: buffer,
        filename: file.name || "document.pdf",
        ...options,
      },
      [buffer]
    );
  }

  setPermissions(permissions) {
    return this.send("SET_PERMISSIONS", permissions);
  }

  setWatermark(watermark) {
    return this.send("SET_WATERMARK", watermark);
  }

  setTheme(themeConfig) {
    return this.send("SET_THEME", themeConfig);
  }

  setPaperMode(mode) {
    return this.send("SET_PAPER_MODE", { mode });
  }

  setPresetMode(mode) {
    return this.send("SET_PRESET_MODE", { mode });
  }

  setToolbar(toolbarConfig) {
    return this.send("SET_TOOLBAR", toolbarConfig);
  }

  toggleToolsDrawer(open) {
    return this.send("TOGGLE_TOOLS_DRAWER", { open });
  }

  setEditorMode(mode) {
    return this.send("SET_EDITOR_MODE", { mode });
  }

  addPresetStamp(stampOptions) {
    return this.send("ADD_PRESET_STAMP", stampOptions);
  }

  openPageOrganizer() {
    return this.send("OPEN_PAGE_ORGANIZER");
  }

  extractPages(range, options = {}) {
    return this.send("EXTRACT_PAGES", { range, ...options });
  }

  exportPageImage(options = {}) {
    return this.send("EXPORT_PAGE_IMAGE", options);
  }

  exportFlattenedPdf(options = {}) {
    return this.send("EXPORT_FLATTENED_PDF", options);
  }

  extractText(scope = "current") {
    return this.send("EXTRACT_TEXT", { scope });
  }

  goToPage(page) {
    return this.send("GO_TO_PAGE", { page });
  }

  setZoom(value) {
    return this.send("SET_ZOOM", { value });
  }

  requestSave(options = {}) {
    return this.send("REQUEST_SAVE", options);
  }

  #emit(eventName, payload) {
    const set = this.#listeners.get(eventName);
    if (!set) {
      return;
    }
    for (const cb of set) {
      cb(payload);
    }
  }

  #onMessage(event) {
    if (event.source !== this.#iframe.contentWindow) {
      return;
    }
    const msg = event.data;
    if (!msg || msg.source !== PROTOCOL_SOURCE) {
      return;
    }

    if (msg.type === "COMMAND_RESULT" && msg.payload?.requestId) {
      const pending = this.#pending.get(msg.payload.requestId);
      if (pending) {
        this.#pending.delete(msg.payload.requestId);
        if (msg.payload.ok) {
          pending.resolve(msg.payload.result);
        } else {
          pending.reject(new Error(msg.payload.error || "Command failed"));
        }
      }
      return;
    }

    if (msg.type === "PDFJS_READY") {
      this.#ready = true;
      this.#emit("ready", msg.payload);
      return;
    }

    const eventMap = {
      DOCUMENT_LOADED: "loaded",
      PAGE_CHANGED: "pagechange",
      SCALE_CHANGED: "scalechange",
      ANNOTATION_CHANGED: "annotationchange",
      SAVED_DATA: "saved",
      PERMISSION_BLOCKED: "blocked",
      ERROR: "error",
    };

    const mapped = eventMap[msg.type];
    if (mapped) {
      this.#emit(mapped, msg.payload);
    }
  }
}

export { PDFViewerClient };
