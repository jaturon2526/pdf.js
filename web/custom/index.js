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

import {
  AnnotationTracker,
  downloadPdfBytes,
  exportDocumentData,
  switchEditorMode,
} from "./annotations.js";
import {
  applyPreInitOptions,
  applyRuntimeViewerConfig,
  getInitialCustomConfig,
} from "./config.js";
import {
  exportCurrentPageImage,
  exportFlattenedPdf,
  extractDocumentText,
} from "./export_tools.js";
import { extractPagesByRange, openPageOrganizer } from "./page_tools.js";
import { IframeBridge } from "./bridge.js";
import { insertStampIntoPage } from "./stamps.js";
import { PermissionsController } from "./permissions.js";
import { ReadingUxController } from "./reading_ux.js";
import { ToolbarController } from "./toolbar.js";
import { ToolsDrawerController } from "./tools_drawer.js";
import { WatermarkManager } from "./watermark.js";

const BLOCKED_MESSAGES_TH = Object.freeze({
  download: "เอกสารนี้ไม่อนุญาตให้ดาวน์โหลด",
  print: "เอกสารนี้ไม่อนุญาตให้พิมพ์",
  copy: "เอกสารนี้ไม่อนุญาตให้คัดลอกข้อความ",
});

function initCustomViewer(app) {
  if (
    !app ||
    app._customViewerInitialized ||
    typeof window === "undefined" ||
    typeof document === "undefined"
  ) {
    return;
  }
  app._customViewerInitialized = true;

  const initialConfig = getInitialCustomConfig();
  applyPreInitOptions(initialConfig);

  let saveMode = initialConfig.saveMode;

  app.initializedPromise.then(() => {
    let bridge = null;
    let openSeq = 0;

    const customFileInput = document.createElement("input");
    customFileInput.id = "customFileInput";
    customFileInput.type = "file";
    customFileInput.accept = ".pdf,application/pdf";
    customFileInput.className = "custom-hidden-file-input";
    document.body.append(customFileInput);

    const toolbar = new ToolbarController({
      onSaveClick: async () => {
        await handleSaveRequest();
      },
      onCloseFileClick: async () => {
        await closeCurrentDocument({ showEmpty: true });
      },
    });

    async function closeCurrentDocument({ showEmpty = true } = {}) {
      if (app.pdfLoadingTask || app.pdfDocument) {
        try {
          await Promise.race([
            app.close(),
            new Promise(resolve => {
              setTimeout(resolve, 2500);
            }),
          ]);
        } catch (err) {
          console.warn("CustomViewer: close() warning:", err);
        }
        // Ensure clean state even if worker destroy timed out on Safari.
        if (app.pdfDocument) {
          app.pdfDocument = null;
          app.pdfThumbnailViewer?.setDocument(null);
          app.pdfViewer?.setDocument(null);
          app.toolbar?.reset();
        }
        app.pdfLoadingTask = null;
      }

      annotations.markSaved();
      toolbar.setDirtyState(false);
      toolbar.setDocumentOpenState(false);

      const progressFill = document.querySelector(
        "#customReadingProgress .custom-reading-progress-fill"
      );
      if (progressFill) {
        progressFill.style.width = "0";
      }

      if (showEmpty) {
        toolbar.showEmptyState({
          onOpenTools: () => {
            toolsDrawer.toggle(true);
          },
        });
        toolbar.showToast("ปิดเอกสารเรียบร้อยแล้ว", "info");
      }
      bridge?.postToHost("DOCUMENT_CLOSED", {});
    }

    async function openLocalPdfFile(file, inputEl = null) {
      if (!file) {
        return;
      }
      const isPdf =
        file.type === "application/pdf" ||
        file.name?.toLowerCase().endsWith(".pdf");
      if (!isPdf) {
        if (inputEl) {
          inputEl.value = "";
        }
        toolbar.showToast("กรุณาเลือกไฟล์ PDF (.pdf) เท่านั้น", "warning");
        return;
      }

      const seq = ++openSeq;
      const filename = file.name || "document.pdf";
      toolbar.showToast(`กำลังเปิด "${filename}"...`, "info");

      try {
        // Read bytes BEFORE resetting input.value (Safari can invalidate File
        // when input.value is cleared early).
        const buffer = await file.arrayBuffer();
        if (inputEl) {
          inputEl.value = "";
        }
        if (seq !== openSeq) {
          return;
        }
        const bytes = new Uint8Array(buffer);

        await closeCurrentDocument({ showEmpty: false });
        if (seq !== openSeq) {
          return;
        }

        await app.open({
          data: bytes,
          filename,
        });
        app.setTitleUsingUrl(filename);
        toolbar.hideEmptyState();
        toolbar.setDocumentOpenState(true);
      } catch (err) {
        console.error("CustomViewer: Failed to open local file:", err);
        toolbar.setDocumentOpenState(Boolean(app.pdfDocument));
        toolbar.showToast(
          `ไม่สามารถเปิดไฟล์ "${filename}" ได้: ${err?.message || "ข้อผิดพลาด"}`,
          "error"
        );
      } finally {
        if (inputEl) {
          inputEl.value = "";
        }
      }
    }

    customFileInput.addEventListener("change", async evt => {
      const file = evt.target.files?.[0];
      if (file) {
        await openLocalPdfFile(file, evt.target);
      }
    });

    // Also intercept built-in #fileInput and Safari drag-and-drop so opening
    // consecutive files (or re-opening the same file) works reliably.
    document.addEventListener(
      "change",
      async evt => {
        const target = evt.target;
        if (target?.id !== "fileInput") {
          return;
        }
        const file = target.files?.[0];
        if (!file) {
          return;
        }
        evt.stopImmediatePropagation();
        await openLocalPdfFile(file, target);
      },
      true
    );

    const mainContainer = document.getElementById("mainContainer");
    if (mainContainer) {
      mainContainer.addEventListener(
        "dragover",
        evt => {
          if (!permissions.state.allowOpenFile) {
            return;
          }
          if (evt.dataTransfer?.types?.includes("Files")) {
            evt.preventDefault();
            evt.stopPropagation();
            evt.dataTransfer.dropEffect = "copy";
          }
        },
        true
      );
      mainContainer.addEventListener(
        "drop",
        async evt => {
          if (!permissions.state.allowOpenFile) {
            return;
          }
          const file = evt.dataTransfer?.files?.[0];
          if (!file) {
            return;
          }
          const isPdf =
            file.type === "application/pdf" ||
            file.name?.toLowerCase().endsWith(".pdf");
          if (!isPdf) {
            return;
          }
          evt.preventDefault();
          evt.stopImmediatePropagation();
          await openLocalPdfFile(file);
        },
        true
      );
    }

    const permissions = new PermissionsController(app, {
      onBlocked: action => {
        const msg = BLOCKED_MESSAGES_TH[action] || "การดำเนินการนี้ถูกจำกัดสิทธิ์";
        toolbar.showToast(msg, "warning");
        bridge?.postToHost("PERMISSION_BLOCKED", { action, message: msg });
      },
    });

    const watermark = new WatermarkManager(app);

    const readingUx = new ReadingUxController(app, {
      toolbar,
      onBookmarksChange: bookmarks => {
        bridge?.postToHost("BOOKMARKS_CHANGED", { bookmarks });
      },
    });

    const toolsDrawer = new ToolsDrawerController({
      app,
      toolbar,
      readingUx,
      watermark,
      permissions,
    });

    const annotations = new AnnotationTracker(app, {
      onChange: detail => {
        toolbar.setDirtyState(detail.isDirty);
        bridge?.postToHost("ANNOTATION_CHANGED", detail);
      },
    });

    async function handleSaveRequest({ triggerDownload, notifyHost } = {}) {
      if (!app.pdfDocument) {
        toolbar.showToast("ยังไม่มีเอกสาร PDF ที่เปิดอยู่", "warning");
        return null;
      }

      toolbar.setSavingState(true);
      try {
        const { data, filename, annotationCount } =
          await exportDocumentData(app);
        annotations.markSaved();
        toolbar.setDirtyState(false);

        const isEmbedded = Boolean(bridge?.isEmbedded);
        const shouldNotifyHost =
          notifyHost ??
          (isEmbedded &&
            (saveMode === "host" ||
              saveMode === "both" ||
              saveMode === "auto"));
        const shouldDownload =
          triggerDownload ??
          (saveMode === "download" ||
            saveMode === "both" ||
            (!isEmbedded && saveMode === "auto"));

        if (shouldDownload) {
          if (permissions.state.allowDownload) {
            downloadPdfBytes(data, filename);
          } else {
            toolbar.showToast(BLOCKED_MESSAGES_TH.download, "warning");
          }
        }

        if (shouldNotifyHost && bridge) {
          // Clone buffer so Transferable won't detach the local download copy.
          const copy = new Uint8Array(data);
          bridge.postToHost(
            "SAVED_DATA",
            {
              filename,
              byteLength: copy.byteLength,
              annotationCount,
              data: copy.buffer,
            },
            [copy.buffer]
          );
        }

        toolbar.showToast(
          shouldDownload
            ? `บันทึกไฟล์ "${filename}" เรียบร้อยแล้ว`
            : `ส่งข้อมูลไฟล์ "${filename}" กลับหน้าหลักเรียบร้อยแล้ว`,
          "success"
        );

        return {
          filename,
          byteLength: data.byteLength,
          annotationCount,
        };
      } catch (err) {
        console.error("CustomViewer: Save failed:", err);
        toolbar.showToast("ไม่สามารถบันทึกเอกสารได้", "error");
        throw err;
      } finally {
        toolbar.setSavingState(false);
      }
    }

    async function applyConfig(cfg = {}) {
      if (cfg.saveMode) {
        saveMode = cfg.saveMode;
      }
      toolbar.applyTheme({
        theme: cfg.theme,
        accentColor: cfg.accentColor,
        brandTitle: cfg.brandTitle,
      });
      if (cfg.paperMode) {
        readingUx.setPaperMode(cfg.paperMode);
      }
      if (cfg.presetMode) {
        readingUx.setPresetMode(cfg.presetMode);
      }
      if (cfg.toolbar) {
        toolbar.applyToolbarConfig(cfg.toolbar);
      }
      if (cfg.permissions) {
        permissions.apply(cfg.permissions);
      }
      if ("watermark" in cfg) {
        watermark.setWatermark(cfg.watermark);
      }
      await applyRuntimeViewerConfig(app, cfg);
    }

    bridge = new IframeBridge({
      allowedOrigin: initialConfig.parentOrigin,
      handlers: {
        INIT_CONFIG: async payload => {
          await applyConfig(payload);
          return { applied: true };
        },
        LOAD_PDF: async payload => {
          if (!payload) {
            throw new Error("LOAD_PDF requires url or data");
          }
          if (payload.data) {
            const bytes = new Uint8Array(payload.data);
            const filename = payload.filename || "document.pdf";
            await closeCurrentDocument({ showEmpty: false });
            await app.open({
              data: bytes,
              filename,
              password: payload.password,
            });
            app.setTitleUsingUrl(filename);
          } else if (payload.url) {
            await closeCurrentDocument({ showEmpty: false });
            await app.open({
              url: payload.url,
              httpHeaders: payload.httpHeaders,
              withCredentials: payload.withCredentials,
              password: payload.password,
            });
          } else {
            throw new Error("LOAD_PDF requires url or data");
          }
          return { loaded: true };
        },
        CLOSE_DOCUMENT: async payload => {
          await closeCurrentDocument({
            showEmpty: payload?.showEmpty !== false,
          });
          return { closed: true };
        },
        SET_PERMISSIONS: payload => {
          permissions.apply(payload);
          return permissions.state;
        },
        SET_WATERMARK: payload => {
          watermark.setWatermark(payload);
          return { active: Boolean(payload?.text) };
        },
        SET_THEME: payload => {
          toolbar.applyTheme(payload);
          return { applied: true };
        },
        SET_PAPER_MODE: payload => ({
          paperMode: readingUx.setPaperMode(payload?.mode),
        }),
        SET_PRESET_MODE: payload => ({
          ok: readingUx.setPresetMode(payload?.mode),
          presetMode: readingUx.presetMode,
        }),
        SET_TOOLBAR: payload => {
          toolbar.applyToolbarConfig(payload);
          return { applied: true };
        },
        TOGGLE_TOOLS_DRAWER: payload => {
          toolsDrawer.toggle(payload?.open);
          return { ok: true };
        },
        SET_EDITOR_MODE: payload => {
          const ok = switchEditorMode(app, payload?.mode);
          return { ok, mode: payload?.mode || "none" };
        },
        ADD_PRESET_STAMP: async payload => insertStampIntoPage(app, payload),
        OPEN_PAGE_ORGANIZER: () => ({ opened: openPageOrganizer(app) }),
        EXTRACT_PAGES: async payload => {
          if (!permissions.state.allowDownload && payload?.download !== false) {
            throw new Error(BLOCKED_MESSAGES_TH.download);
          }
          const res = await extractPagesByRange(app, payload?.range, {
            download: payload?.download !== false,
          });
          return { filename: res.filename, pages: res.pages };
        },
        EXPORT_PAGE_IMAGE: async payload => {
          if (!permissions.state.allowDownload) {
            throw new Error(BLOCKED_MESSAGES_TH.download);
          }
          return exportCurrentPageImage(app, {
            format: payload?.format || "png",
            scale: payload?.scale || 2,
            watermark:
              payload?.includeWatermark === false ? null : watermark.options,
          });
        },
        EXPORT_FLATTENED_PDF: async payload => {
          if (!permissions.state.allowDownload && payload?.download !== false) {
            throw new Error(BLOCKED_MESSAGES_TH.download);
          }
          const res = await exportFlattenedPdf(app, {
            watermark:
              payload?.includeWatermark === false ? null : watermark.options,
            addPageNumber: Boolean(payload?.addPageNumber),
            download: payload?.download !== false,
          });
          return { filename: res.filename, totalPages: res.totalPages };
        },
        EXTRACT_TEXT: async payload => {
          if (!permissions.state.allowCopy) {
            throw new Error(BLOCKED_MESSAGES_TH.copy);
          }
          return extractDocumentText(app, {
            scope: payload?.scope || "current",
          });
        },
        GO_TO_PAGE: payload => {
          const page = Number.parseInt(payload?.page, 10);
          if (page >= 1 && page <= app.pagesCount) {
            app.page = page;
            return { page };
          }
          return { page: app.page };
        },
        SET_ZOOM: payload => {
          if (payload?.value && app.pdfViewer) {
            app.pdfViewer.currentScaleValue = String(payload.value);
          }
          return { scale: app.pdfViewer?.currentScaleValue };
        },
        REQUEST_SAVE: async payload =>
          handleSaveRequest({
            triggerDownload: payload?.triggerDownload,
            notifyHost: payload?.notifyHost ?? true,
          }),
      },
    });

    // Apply initial config from defaults + URL query parameters.
    toolbar.applyTheme({
      theme: initialConfig.theme,
      accentColor: initialConfig.accentColor,
      brandTitle: initialConfig.brandTitle,
    });
    readingUx.setPaperMode(initialConfig.paperMode);
    if (initialConfig.presetMode && initialConfig.presetMode !== "full") {
      readingUx.setPresetMode(initialConfig.presetMode);
    }
    toolbar.applyToolbarConfig(initialConfig.toolbar);
    permissions.apply(initialConfig.permissions);
    if (initialConfig.watermark) {
      watermark.setWatermark(initialConfig.watermark);
    }
    if (initialConfig.noDefaultFile && !app.pdfDocument) {
      toolbar.showEmptyState({
        onOpenTools: () => {
          toolsDrawer.toggle(true);
        },
      });
    }

    // Forward key PDF.js viewer events to Host App.
    app.eventBus.on("documentloaded", () => {
      toolbar.hideEmptyState();
      toolbar.setDocumentOpenState(true);
      bridge.postToHost("DOCUMENT_LOADED", {
        numPages: app.pagesCount,
        filename: app._docFilename || "",
      });
    });

    app.eventBus.on("pagechanging", evt => {
      bridge.postToHost("PAGE_CHANGED", {
        pageNumber: evt.pageNumber,
        numPages: app.pagesCount,
      });
    });

    app.eventBus.on("scalechanging", evt => {
      bridge.postToHost("SCALE_CHANGED", {
        scale: evt.scale,
        presetValue: evt.presetValue || null,
      });
    });

    // Expose a clean global handle for debugging or same-origin host access.
    window.PDFViewerCustom = {
      applyConfig,
      setPermissions: p => permissions.apply(p),
      setWatermark: w => watermark.setWatermark(w),
      setTheme: t => toolbar.applyTheme(t),
      setPaperMode: m => readingUx.setPaperMode(m),
      setPresetMode: m => readingUx.setPresetMode(m),
      setToolbar: c => toolbar.applyToolbarConfig(c),
      toggleToolsDrawer: open => toolsDrawer.toggle(open),
      setEditorMode: mode => switchEditorMode(app, mode),
      addStamp: opts => insertStampIntoPage(app, opts),
      openPageOrganizer: () => openPageOrganizer(app),
      extractPages: (range, opts) => extractPagesByRange(app, range, opts),
      exportPageImage: opts =>
        exportCurrentPageImage(app, { watermark: watermark.options, ...opts }),
      exportFlattenedPdf: opts =>
        exportFlattenedPdf(app, { watermark: watermark.options, ...opts }),
      extractText: opts => extractDocumentText(app, opts),
      closeDocument: opts => closeCurrentDocument(opts),
      saveDocument: opts => handleSaveRequest(opts),
    };

    bridge.postToHost("PDFJS_READY", {
      locale: initialConfig.locale,
      theme: initialConfig.theme,
      paperMode: readingUx.paperMode,
      permissions: permissions.state,
    });
  });
}

export { initCustomViewer };
