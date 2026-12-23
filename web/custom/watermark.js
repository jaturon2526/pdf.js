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

const DEFAULT_WATERMARK_OPTIONS = Object.freeze({
  text: "",
  subtext: "",
  color: "rgba(180, 30, 30, 0.16)",
  fontSize: 26,
  angle: -32,
  tiled: true,
  gapX: 240,
  gapY: 170,
  includeTimestamp: false,
  print: true,
});

function escapeXml(str) {
  return String(str)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}

function buildWatermarkSvgDataUrl(opts) {
  const lines = [opts.text];
  if (opts.subtext) {
    lines.push(opts.subtext);
  }
  if (opts.includeTimestamp) {
    const now = new Date();
    lines.push(
      now.toLocaleString("th-TH", {
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
      })
    );
  }

  const width = opts.tiled ? Math.max(160, opts.gapX) : 600;
  const height = opts.tiled ? Math.max(120, opts.gapY) : 600;
  const cx = width / 2;
  const cy = height / 2;
  const baseFontSize = Number(opts.fontSize) || 26;
  const lineGap = Math.round(baseFontSize * 1.35);
  const startY = cy - ((lines.length - 1) * lineGap) / 2;

  const textNodes = lines
    .map((line, index) => {
      const size =
        index === 0
          ? baseFontSize
          : Math.max(12, Math.round(baseFontSize * 0.62));
      const weight = index === 0 ? "600" : "400";
      const y = startY + index * lineGap;
      return `<text x="${cx}" y="${y}" text-anchor="middle" dominant-baseline="middle" fill="${escapeXml(opts.color)}" font-family="Sarabun, Noto Sans Thai, system-ui, sans-serif" font-size="${size}" font-weight="${weight}">${escapeXml(line)}</text>`;
    })
    .join("");

  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">` +
    `<g transform="rotate(${Number(opts.angle) || -32} ${cx} ${cy})">${textNodes}</g>` +
    `</svg>`;

  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

class WatermarkManager {
  #app = null;

  #options = null;

  #svgUrl = null;

  #viewerObserver = null;

  #printObserver = null;

  #isApplying = false;

  constructor(app) {
    this.#app = app;
    this.#bindEvents();
  }

  get options() {
    return this.#options ? { ...this.#options } : null;
  }

  setWatermark(config) {
    if (!config || !config.text || !String(config.text).trim()) {
      this.#options = null;
      this.#svgUrl = null;
      this.#clearAll();
      return;
    }

    this.#options = {
      ...DEFAULT_WATERMARK_OPTIONS,
      ...config,
    };
    this.#svgUrl = buildWatermarkSvgDataUrl(this.#options);
    this.#applyToAllPages();
  }

  #bindEvents() {
    this.#app.eventBus.on("pagerendered", ({ source }) => {
      if (this.#options && source?.div) {
        this.#applyToPageElement(source.div);
      }
    });

    const viewerEl = document.getElementById("viewer");
    if (viewerEl) {
      this.#viewerObserver = new MutationObserver(() => {
        if (this.#isApplying || !this.#options) {
          return;
        }
        this.#applyToAllPages();
      });
      this.#viewerObserver.observe(viewerEl, {
        childList: true,
        subtree: true,
      });
    }

    const printContainer = document.getElementById("printContainer");
    if (printContainer) {
      this.#printObserver = new MutationObserver(mutations => {
        if (!this.#options || !this.#options.print) {
          return;
        }
        for (const mutation of mutations) {
          for (const node of mutation.addedNodes) {
            if (
              node instanceof HTMLElement &&
              node.classList.contains("printedPage")
            ) {
              this.#applyToPrintedPage(node);
            }
          }
        }
      });
      this.#printObserver.observe(printContainer, { childList: true });
    }
  }

  #applyToAllPages() {
    if (!this.#options) {
      return;
    }
    this.#isApplying = true;
    try {
      const pages = document.querySelectorAll("#viewer .page");
      for (const pageEl of pages) {
        this.#applyToPageElement(pageEl);
      }
    } finally {
      this.#isApplying = false;
    }
  }

  #applyToPageElement(pageEl) {
    if (!this.#options || !this.#svgUrl) {
      return;
    }
    let layer = pageEl.querySelector(":scope > .custom-watermark-layer");
    if (!layer) {
      layer = document.createElement("div");
      layer.className = "custom-watermark-layer";
      layer.setAttribute("aria-hidden", "true");
      pageEl.append(layer);
    }

    layer.style.backgroundImage = `url("${this.#svgUrl}")`;
    layer.style.backgroundRepeat = this.#options.tiled ? "repeat" : "no-repeat";
    layer.style.backgroundPosition = "center";
    layer.style.backgroundSize = this.#options.tiled ? "auto" : "75% auto";
  }

  #applyToPrintedPage(printedPageEl) {
    if (
      !this.#options ||
      !this.#svgUrl ||
      printedPageEl.querySelector(":scope > .custom-print-watermark")
    ) {
      return;
    }

    // Use a tiled or centered SVG overlay printed above the page image.
    const overlay = document.createElement("div");
    overlay.className = "custom-print-watermark";
    overlay.setAttribute("aria-hidden", "true");
    overlay.style.backgroundImage = `url("${this.#svgUrl}")`;
    overlay.style.backgroundRepeat = this.#options.tiled
      ? "repeat"
      : "no-repeat";
    overlay.style.backgroundPosition = "center";
    overlay.style.backgroundSize = this.#options.tiled ? "auto" : "75% auto";
    printedPageEl.append(overlay);
  }

  #clearAll() {
    this.#isApplying = true;
    try {
      for (const el of document.querySelectorAll(
        ".custom-watermark-layer, .custom-print-watermark"
      )) {
        el.remove();
      }
    } finally {
      this.#isApplying = false;
    }
  }
}

export { WatermarkManager };
