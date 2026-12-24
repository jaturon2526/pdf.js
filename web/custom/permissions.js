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

class PermissionsController {
  #app = null;

  #onBlocked = null;

  #originals = null;

  #boundKeyDown = null;

  #boundCopy = null;

  #boundContextMenu = null;

  #state = {
    allowDownload: true,
    allowPrint: true,
    allowCopy: true,
    allowOpenFile: true,
  };

  constructor(app, { onBlocked } = {}) {
    this.#app = app;
    this.#onBlocked = onBlocked;
    this.#installWrappers();
    this.#installDomGuards();
  }

  get state() {
    return { ...this.#state };
  }

  apply(nextPermissions = {}) {
    this.#state = {
      ...this.#state,
      ...nextPermissions,
    };
    this.#syncUi();
  }

  #notifyBlocked(action) {
    this.#onBlocked?.(action);
  }

  #installWrappers() {
    const app = this.#app;
    if (this.#originals) {
      return;
    }
    this.#originals = {
      download: app.download.bind(app),
      save: app.save.bind(app),
      downloadOrSave: app.downloadOrSave.bind(app),
      triggerPrinting: app.triggerPrinting.bind(app),
      beforePrint: app.beforePrint.bind(app),
    };

    app.download = async (...args) => {
      if (!this.#state.allowDownload) {
        this.#notifyBlocked("download");
        return undefined;
      }
      return this.#originals.download(...args);
    };

    app.save = async (...args) => {
      if (!this.#state.allowDownload) {
        this.#notifyBlocked("download");
        return undefined;
      }
      return this.#originals.save(...args);
    };

    app.downloadOrSave = async (...args) => {
      if (!this.#state.allowDownload) {
        this.#notifyBlocked("download");
        return undefined;
      }
      return this.#originals.downloadOrSave(...args);
    };

    app.triggerPrinting = async (...args) => {
      if (!this.#state.allowPrint) {
        this.#notifyBlocked("print");
        return undefined;
      }
      return this.#originals.triggerPrinting(...args);
    };

    app.beforePrint = (...args) => {
      if (!this.#state.allowPrint) {
        this.#notifyBlocked("print");
        return undefined;
      }
      return this.#originals.beforePrint(...args);
    };
  }

  #installDomGuards() {
    this.#boundKeyDown = evt => {
      const cmdOrCtrl = evt.ctrlKey || evt.metaKey;
      if (!cmdOrCtrl) {
        return;
      }
      const key = evt.key.toLowerCase();

      if (key === "s" && !this.#state.allowDownload) {
        evt.preventDefault();
        evt.stopImmediatePropagation();
        this.#notifyBlocked("download");
        return;
      }

      if (key === "p" && !this.#state.allowPrint) {
        evt.preventDefault();
        evt.stopImmediatePropagation();
        this.#notifyBlocked("print");
        return;
      }

      if ((key === "c" || key === "x") && !this.#state.allowCopy) {
        const tag = evt.target?.tagName;
        const isEditable =
          tag === "INPUT" ||
          tag === "TEXTAREA" ||
          evt.target?.isContentEditable;
        if (!isEditable) {
          evt.preventDefault();
          evt.stopImmediatePropagation();
          this.#notifyBlocked("copy");
        }
      }
    };

    this.#boundCopy = evt => {
      if (this.#state.allowCopy) {
        return;
      }
      const tag = evt.target?.tagName;
      const isEditable =
        tag === "INPUT" || tag === "TEXTAREA" || evt.target?.isContentEditable;
      if (!isEditable) {
        evt.preventDefault();
        evt.stopImmediatePropagation();
        this.#notifyBlocked("copy");
      }
    };

    this.#boundContextMenu = evt => {
      if (this.#state.allowCopy) {
        return;
      }
      if (evt.target?.closest?.("#viewerContainer")) {
        evt.preventDefault();
      }
    };

    window.addEventListener("keydown", this.#boundKeyDown, true);
    document.addEventListener("copy", this.#boundCopy, true);
    document.addEventListener("cut", this.#boundCopy, true);
    document.addEventListener("contextmenu", this.#boundContextMenu, true);
  }

  #syncUi() {
    const root = document.documentElement;
    root.dataset.customNoDownload = String(!this.#state.allowDownload);
    root.dataset.customNoPrint = String(!this.#state.allowPrint);
    root.dataset.customNoCopy = String(!this.#state.allowCopy);
    root.dataset.customNoOpenFile = String(!this.#state.allowOpenFile);

    const toggleElement = (id, allowed) => {
      const el = document.getElementById(id);
      if (el) {
        el.hidden = !allowed;
        el.disabled = !allowed;
      }
    };

    toggleElement("downloadButton", this.#state.allowDownload);
    toggleElement("secondaryDownload", this.#state.allowDownload);
    toggleElement("printButton", this.#state.allowPrint);
    toggleElement("secondaryPrint", this.#state.allowPrint);
    toggleElement("secondaryOpenFile", this.#state.allowOpenFile);
    toggleElement("customOpenFileButton", this.#state.allowOpenFile);
    toggleElement("customFileInput", this.#state.allowOpenFile);
  }
}

export { PermissionsController };
