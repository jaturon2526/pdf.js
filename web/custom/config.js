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

import { AppOptions } from "../app_options.js";

const DEFAULT_CUSTOM_CONFIG = Object.freeze({
  locale: "th",
  defaultZoomValue: "page-width",
  sidebarViewOnLoad: 0,
  theme: "auto", // "auto" | "light" | "dark"
  accentColor: "#2563eb",
  brandTitle: "",
  saveMode: "auto", // "auto" | "download" | "host" | "both"
  parentOrigin: "*",
  permissions: {
    allowDownload: true,
    allowPrint: true,
    allowCopy: true,
    allowOpenFile: true,
  },
  toolbar: {
    showCustomSave: true,
  },
  watermark: null,
});

function parseBoolParam(params, key, defaultValue) {
  if (!params.has(key)) {
    return defaultValue;
  }
  const value = params.get(key).toLowerCase();
  if (value === "1" || value === "true" || value === "yes") {
    return true;
  }
  return value === "0" || value === "false" || value === "no"
    ? false
    : defaultValue;
}

function getInitialCustomConfig() {
  const params = new URLSearchParams(window.location.search);
  const isMobile =
    typeof navigator !== "undefined" &&
    /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);

  const allowDownload = !parseBoolParam(params, "noDownload", false);
  const allowPrint = !parseBoolParam(params, "noPrint", false);
  const allowCopy = !parseBoolParam(params, "noCopy", false);
  const allowOpenFile = !parseBoolParam(params, "noOpenFile", false);

  const watermarkText = params.get("watermark");
  const watermark = watermarkText
    ? {
        text: watermarkText,
        subtext: params.get("watermarkSubtext") || "",
        tiled: parseBoolParam(params, "watermarkTiled", true),
        print: parseBoolParam(params, "watermarkPrint", true),
      }
    : null;

  return {
    locale: params.get("lang") || DEFAULT_CUSTOM_CONFIG.locale,
    defaultZoomValue:
      params.get("zoom") ||
      (isMobile ? "auto" : DEFAULT_CUSTOM_CONFIG.defaultZoomValue),
    sidebarViewOnLoad: params.has("sidebar")
      ? Number.parseInt(params.get("sidebar"), 10) || 0
      : DEFAULT_CUSTOM_CONFIG.sidebarViewOnLoad,
    theme: params.get("theme") || DEFAULT_CUSTOM_CONFIG.theme,
    paperMode: params.get("paperMode") || "normal",
    presetMode: params.get("preset") || "full",
    accentColor: params.get("accent") || DEFAULT_CUSTOM_CONFIG.accentColor,
    brandTitle: params.get("brand") || DEFAULT_CUSTOM_CONFIG.brandTitle,
    saveMode: params.get("saveMode") || DEFAULT_CUSTOM_CONFIG.saveMode,
    noDefaultFile:
      parseBoolParam(params, "noDefaultFile", false) && !params.has("file"),
    parentOrigin:
      params.get("parentOrigin") || DEFAULT_CUSTOM_CONFIG.parentOrigin,
    permissions: {
      allowDownload,
      allowPrint,
      allowCopy,
      allowOpenFile,
    },
    toolbar: {
      showCustomSave: parseBoolParam(params, "showSave", true),
    },
    watermark,
  };
}

function applyPreInitOptions(config) {
  if (config.locale) {
    AppOptions.set("localeProperties", { lang: config.locale });
  }
  if (config.defaultZoomValue) {
    AppOptions.set("defaultZoomValue", config.defaultZoomValue);
  }
  if (typeof config.sidebarViewOnLoad === "number") {
    AppOptions.set("sidebarViewOnLoad", config.sidebarViewOnLoad);
  }

  // Enable full annotation, signature, and page organization tooling.
  AppOptions.set("enableSignatureEditor", true);
  AppOptions.set("enableHighlightFloatingButton", true);
  AppOptions.set("enableComment", true);
  AppOptions.set("enablePermissions", true);
  AppOptions.set("enableSplitMerge", true);

  // If embedded with a specific file to be loaded via postMessage, avoid
  // loading the default demo PDF when `?noDefaultFile=1` is passed.
  const params = new URLSearchParams(window.location.search);
  if (parseBoolParam(params, "noDefaultFile", false) && !params.has("file")) {
    AppOptions.set("defaultUrl", "");
  }
}

async function applyRuntimeViewerConfig(app, config) {
  if (config.locale && app.l10n?.getLanguage?.() !== config.locale) {
    AppOptions.set("localeProperties", { lang: config.locale });
    try {
      await app.l10n?.pause?.();
      if (typeof app.externalServices?.createL10n === "function") {
        const nextL10n = await app.externalServices.createL10n();
        if (nextL10n) {
          app.l10n = nextL10n;
          await nextL10n.translate(document.documentElement);
        }
      }
    } catch (err) {
      console.warn("CustomViewer: Failed to switch locale:", err);
    }
  }

  if (config.defaultZoomValue && app.pdfViewer) {
    AppOptions.set("defaultZoomValue", config.defaultZoomValue);
    if (app.pdfDocument) {
      app.pdfViewer.currentScaleValue = config.defaultZoomValue;
    }
  }

  if (typeof config.sidebarViewOnLoad === "number" && app.viewsManager) {
    if (config.sidebarViewOnLoad === 0) {
      app.viewsManager.close();
    } else {
      app.viewsManager.open();
    }
  }
}

export {
  applyPreInitOptions,
  applyRuntimeViewerConfig,
  DEFAULT_CUSTOM_CONFIG,
  getInitialCustomConfig,
};
