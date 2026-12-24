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
  buildPdfFromImageFiles,
  downloadTextFile,
  exportCurrentPageImage,
  exportFlattenedPdf,
  exportFormValuesJson,
  extractDocumentText,
  importFormValuesJson,
  SpeechReader,
} from "./export_tools.js";
import {
  BUILTIN_STAMP_PRESETS,
  deleteCustomStampPreset,
  getSavedCustomStamps,
  insertStampIntoPage,
  saveCustomStampPreset,
} from "./stamps.js";
import { extractPagesByRange, openPageOrganizer } from "./page_tools.js";
import { PRESET_MODES } from "./reading_ux.js";

function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, val] of Object.entries(attrs)) {
    if (key === "className") {
      node.className = val;
    } else if (key === "textContent") {
      node.textContent = val;
    } else if (key.startsWith("on") && typeof val === "function") {
      node.addEventListener(key.slice(2).toLowerCase(), val);
    } else if (val !== undefined && val !== null) {
      node.setAttribute(key, String(val));
    }
  }
  for (const child of children) {
    if (child !== null && child !== undefined) {
      node.append(child);
    }
  }
  return node;
}

function createToolsSvgIcon() {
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

  const rect1 = document.createElementNS(svgNS, "rect");
  rect1.setAttribute("x", "3");
  rect1.setAttribute("y", "3");
  rect1.setAttribute("width", "7");
  rect1.setAttribute("height", "7");
  rect1.setAttribute("rx", "1");

  const rect2 = document.createElementNS(svgNS, "rect");
  rect2.setAttribute("x", "14");
  rect2.setAttribute("y", "3");
  rect2.setAttribute("width", "7");
  rect2.setAttribute("height", "7");
  rect2.setAttribute("rx", "1");

  const rect3 = document.createElementNS(svgNS, "rect");
  rect3.setAttribute("x", "3");
  rect3.setAttribute("y", "14");
  rect3.setAttribute("width", "7");
  rect3.setAttribute("height", "7");
  rect3.setAttribute("rx", "1");

  const rect4 = document.createElementNS(svgNS, "rect");
  rect4.setAttribute("x", "14");
  rect4.setAttribute("y", "14");
  rect4.setAttribute("width", "7");
  rect4.setAttribute("height", "7");
  rect4.setAttribute("rx", "1");

  svg.append(rect1, rect2, rect3, rect4);
  return svg;
}

class ToolsDrawerController {
  #app = null;

  #toolbar = null;

  #readingUx = null;

  #watermark = null;

  #permissions = null;

  #speech = null;

  #drawer = null;

  #toggleBtn = null;

  #bookmarksListEl = null;

  #customStampsWrapEl = null;

  #activeTab = "reading";

  constructor({ app, toolbar, readingUx, watermark, permissions }) {
    this.#app = app;
    this.#toolbar = toolbar;
    this.#readingUx = readingUx;
    this.#watermark = watermark;
    this.#permissions = permissions;
    this.#speech = new SpeechReader(app);

    this.#injectToggleButton();
    this.#buildDrawer();
  }

  toggle(forceOpen) {
    if (!this.#drawer) {
      return;
    }
    const next =
      typeof forceOpen === "boolean"
        ? forceOpen
        : !this.#drawer.classList.contains("is-open");
    this.#drawer.classList.toggle("is-open", next);
    this.#toggleBtn?.classList.toggle("toggled", next);
    if (next) {
      this.refreshBookmarks();
      this.#renderCustomStamps();
    }
  }

  refreshBookmarks() {
    if (!this.#bookmarksListEl) {
      return;
    }
    this.#bookmarksListEl.textContent = "";
    const items = this.#readingUx.getBookmarks();
    if (items.length === 0) {
      this.#bookmarksListEl.append(
        el("p", {
          className: "custom-drawer-empty",
          textContent: "ยังไม่มีหน้าคั่นไว้",
        })
      );
      return;
    }
    for (const item of items) {
      const row = el(
        "div",
        { className: "custom-bookmark-row" },
        el("button", {
          type: "button",
          className: "custom-bookmark-jump",
          textContent: `หน้า ${item.page}: ${item.label}`,
          onClick: () => {
            this.#readingUx.goToBookmark(item.page);
          },
        }),
        el("button", {
          type: "button",
          className: "custom-icon-delete",
          title: "ลบคั่นหน้า",
          textContent: "×",
          onClick: () => {
            this.#readingUx.removeBookmark(item.page);
            this.refreshBookmarks();
          },
        })
      );
      this.#bookmarksListEl.append(row);
    }
  }

  #injectToggleButton() {
    const rightToolbar = document.getElementById("toolbarViewerRight");
    if (!rightToolbar || document.getElementById("customToolsButton")) {
      return;
    }
    const btn = document.createElement("button");
    btn.id = "customToolsButton";
    btn.type = "button";
    btn.className = "toolbarButton custom-tools-button";
    btn.title = "เครื่องมือเสริม (โหมดอ่าน, ตราประทับ, จัดการหน้า, ส่งออก)";

    const label = el("span", {
      className: "custom-tools-button-label",
      textContent: "เครื่องมือ",
    });
    btn.append(createToolsSvgIcon(), label);
    btn.addEventListener("click", () => this.toggle());

    const anchor =
      document.getElementById("customOpenFileButton") ||
      document.getElementById("customSaveButton");
    if (anchor && anchor.parentElement === rightToolbar) {
      anchor.before(btn);
    } else {
      rightToolbar.prepend(btn);
    }
    this.#toggleBtn = btn;
  }

  #buildDrawer() {
    if (document.getElementById("customToolsDrawer")) {
      this.#drawer = document.getElementById("customToolsDrawer");
      return;
    }

    const header = el(
      "div",
      { className: "custom-drawer-header" },
      el("span", {
        className: "custom-drawer-title",
        textContent: "เครื่องมือเสริม PDF",
      }),
      el("button", {
        type: "button",
        className: "custom-drawer-close",
        title: "ปิดแผงเครื่องมือ",
        textContent: "×",
        onClick: () => this.toggle(false),
      })
    );

    const tabs = [
      { id: "reading", label: "การอ่าน" },
      { id: "stamps", label: "ตราประทับ" },
      { id: "pages", label: "จัดการหน้า" },
      { id: "export", label: "ส่งออก" },
    ];

    const tabBar = el("div", { className: "custom-drawer-tabs" });
    const panels = new Map();

    const switchTab = id => {
      this.#activeTab = id;
      for (const btn of tabBar.querySelectorAll("button")) {
        btn.classList.toggle("is-active", btn.dataset.tab === id);
      }
      for (const [panelId, panelEl] of panels) {
        panelEl.hidden = panelId !== id;
      }
    };

    for (const tab of tabs) {
      tabBar.append(
        el("button", {
          type: "button",
          className: `custom-drawer-tab${tab.id === this.#activeTab ? " is-active" : ""}`,
          "data-tab": tab.id,
          textContent: tab.label,
          onClick: () => switchTab(tab.id),
        })
      );
    }

    const readingPanel = this.#buildReadingPanel();
    const stampsPanel = this.#buildStampsPanel();
    const pagesPanel = this.#buildPagesPanel();
    const exportPanel = this.#buildExportPanel();

    panels.set("reading", readingPanel);
    panels.set("stamps", stampsPanel);
    panels.set("pages", pagesPanel);
    panels.set("export", exportPanel);

    stampsPanel.hidden = true;
    pagesPanel.hidden = true;
    exportPanel.hidden = true;

    const body = el(
      "div",
      { className: "custom-drawer-body" },
      readingPanel,
      stampsPanel,
      pagesPanel,
      exportPanel
    );

    const drawer = el(
      "aside",
      {
        id: "customToolsDrawer",
        className: "custom-tools-drawer",
        "aria-label": "เครื่องมือเสริม PDF",
      },
      header,
      tabBar,
      body
    );

    document.body.append(drawer);
    this.#drawer = drawer;
  }

  #buildReadingPanel() {
    const paperModes = [
      { id: "normal", label: "ปกติ" },
      { id: "sepia", label: "ถนอมสายตา (Sepia)" },
      { id: "dark-paper", label: "กระดาษมืด (กลางคืน)" },
      { id: "high-contrast", label: "คมชัดสูง" },
    ];

    const paperGrid = el("div", { className: "custom-btn-grid" });
    for (const mode of paperModes) {
      paperGrid.append(
        el("button", {
          type: "button",
          className: "custom-action-btn",
          textContent: mode.label,
          onClick: () => {
            this.#readingUx.setPaperMode(mode.id);
            this.#toolbar.showToast(`โหมดกระดาษ: ${mode.label}`, "info");
          },
        })
      );
    }

    const presetGrid = el("div", { className: "custom-btn-grid" });
    for (const [key, preset] of Object.entries(PRESET_MODES)) {
      presetGrid.append(
        el("button", {
          type: "button",
          className: "custom-action-btn",
          textContent: preset.label,
          onClick: () => {
            this.#readingUx.setPresetMode(key);
            this.#toolbar.showToast(`สลับเป็น${preset.label}`, "info");
          },
        })
      );
    }

    const bookmarkInput = el("input", {
      type: "text",
      className: "custom-input",
      placeholder: "โน้ตคั่นหน้า (เว้นว่างใช้เลขหน้า)",
    });
    const addBookmarkBtn = el("button", {
      type: "button",
      className: "custom-action-btn is-primary",
      textContent: "+ คั่นหน้าปัจจุบัน",
      onClick: () => {
        this.#readingUx.addBookmark(bookmarkInput.value);
        bookmarkInput.value = "";
        this.refreshBookmarks();
        this.#toolbar.showToast(`คั่นหน้า ${this.#app.page} แล้ว`, "success");
      },
    });
    this.#bookmarksListEl = el("div", { className: "custom-bookmarks-list" });

    const rateSelect = el(
      "select",
      { className: "custom-input" },
      el("option", { value: "0.85", textContent: "ช้า (0.85x)" }),
      el("option", {
        value: "1",
        selected: "selected",
        textContent: "ปกติ (1.0x)",
      }),
      el("option", { value: "1.25", textContent: "เร็ว (1.25x)" }),
      el("option", { value: "1.5", textContent: "เร็วมาก (1.5x)" })
    );

    const speechRow = el(
      "div",
      { className: "custom-btn-row" },
      el("button", {
        type: "button",
        className: "custom-action-btn is-primary",
        textContent: "อ่านหน้านี้",
        onClick: async () => {
          try {
            await this.#speech.speakCurrentPage({
              rate: Number.parseFloat(rateSelect.value),
            });
            this.#toolbar.showToast("กำลังอ่านออกเสียงหน้าปัจจุบัน...", "info");
          } catch (err) {
            this.#toolbar.showToast(err.message, "warning");
          }
        },
      }),
      el("button", {
        type: "button",
        className: "custom-action-btn",
        textContent: "หยุดอ่าน",
        onClick: () => {
          this.#speech.stop();
        },
      })
    );

    return el(
      "div",
      { className: "custom-drawer-panel" },
      el(
        "section",
        { className: "custom-drawer-section" },
        el("h3", { textContent: "โหมดกระดาษอ่านสบายตา" }),
        paperGrid
      ),
      el(
        "section",
        { className: "custom-drawer-section" },
        el("h3", { textContent: "โหมดเครื่องมือสำเร็จรูป" }),
        presetGrid
      ),
      el(
        "section",
        { className: "custom-drawer-section" },
        el("h3", { textContent: "คั่นหน้าส่วนตัว (เก็บในเครื่อง)" }),
        bookmarkInput,
        addBookmarkBtn,
        this.#bookmarksListEl
      ),
      el(
        "section",
        { className: "custom-drawer-section" },
        el("h3", { textContent: "อ่านออกเสียง (Text-to-Speech)" }),
        rateSelect,
        speechRow
      )
    );
  }

  #buildStampsPanel() {
    const builtinGrid = el("div", { className: "custom-btn-grid" });
    for (const preset of BUILTIN_STAMP_PRESETS) {
      const btn = el("button", {
        type: "button",
        className: "custom-stamp-chip",
        textContent: preset.text,
        onClick: async () => {
          try {
            await insertStampIntoPage(this.#app, preset);
            this.#toolbar.showToast(
              `วางตราประทับ "${preset.text}" แล้ว (ลากย้าย/ย่อขยายได้)`,
              "success"
            );
          } catch (err) {
            this.#toolbar.showToast(err.message, "error");
          }
        },
      });
      btn.style.borderColor = preset.color;
      btn.style.color = preset.color;
      builtinGrid.append(btn);
    }

    const customText = el("input", {
      type: "text",
      className: "custom-input",
      placeholder: "ข้อความตราประทับ เช่น ตรวจแล้ว / จ่ายแล้ว",
    });
    const customSub = el("input", {
      type: "text",
      className: "custom-input",
      placeholder: "บรรทัดรอง (เว้นว่างใส่วันที่อัตโนมัติ)",
    });
    const colorInput = el("input", {
      type: "color",
      value: "#1d4ed8",
      className: "custom-color-input",
    });
    const dateCheck = el("input", { type: "checkbox", checked: "checked" });
    const colorRow = el(
      "div",
      { className: "custom-inline-row" },
      el("label", { className: "custom-check-label" }, "สี ", colorInput),
      el(
        "label",
        { className: "custom-check-label" },
        dateCheck,
        " ใส่วันที่อัตโนมัติ"
      )
    );

    const customBtnRow = el(
      "div",
      { className: "custom-btn-row" },
      el("button", {
        type: "button",
        className: "custom-action-btn is-primary",
        textContent: "วางบนหน้านี้",
        onClick: async () => {
          if (!customText.value.trim()) {
            this.#toolbar.showToast("กรุณาพิมพ์ข้อความตราประทับ", "warning");
            return;
          }
          try {
            await insertStampIntoPage(this.#app, {
              text: customText.value.trim(),
              subtext: customSub.value.trim(),
              color: colorInput.value,
              includeDate: dateCheck.checked,
            });
            this.#toolbar.showToast("วางตราประทับเรียบร้อยแล้ว", "success");
          } catch (err) {
            this.#toolbar.showToast(err.message, "error");
          }
        },
      }),
      el("button", {
        type: "button",
        className: "custom-action-btn",
        textContent: "เก็บไว้ใช้ซ้ำ",
        onClick: () => {
          if (!customText.value.trim()) {
            this.#toolbar.showToast("กรุณาพิมพ์ข้อความก่อนบันทึก", "warning");
            return;
          }
          saveCustomStampPreset({
            text: customText.value.trim(),
            subtext: customSub.value.trim(),
            color: colorInput.value,
            includeDate: dateCheck.checked,
          });
          this.#renderCustomStamps();
          this.#toolbar.showToast("บันทึกตราประทับไว้ในเครื่องแล้ว", "success");
        },
      })
    );

    this.#customStampsWrapEl = el("div", { className: "custom-stamps-saved" });

    // Quick Watermark settings right in the drawer.
    const wmText = el("input", {
      type: "text",
      className: "custom-input",
      placeholder: "ข้อความ Watermark (เช่น ห้ามเผยแพร่)",
    });
    const wmSub = el("input", {
      type: "text",
      className: "custom-input",
      placeholder: "ข้อความบรรทัดรอง (ไม่บังคับ)",
    });
    const wmTiled = el("input", { type: "checkbox", checked: "checked" });
    const wmTime = el("input", { type: "checkbox", checked: "checked" });
    const wmRow = el(
      "div",
      { className: "custom-btn-row" },
      el("button", {
        type: "button",
        className: "custom-action-btn is-primary",
        textContent: "แสดง Watermark",
        onClick: () => {
          this.#watermark.setWatermark(
            wmText.value.trim()
              ? {
                  text: wmText.value.trim(),
                  subtext: wmSub.value.trim(),
                  tiled: wmTiled.checked,
                  includeTimestamp: wmTime.checked,
                  print: true,
                }
              : null
          );
          this.#toolbar.showToast("อัปเดต Watermark แล้ว", "success");
        },
      }),
      el("button", {
        type: "button",
        className: "custom-action-btn",
        textContent: "ล้าง",
        onClick: () => {
          wmText.value = "";
          wmSub.value = "";
          this.#watermark.setWatermark(null);
          this.#toolbar.showToast("ลบ Watermark แล้ว", "info");
        },
      })
    );

    return el(
      "div",
      { className: "custom-drawer-panel" },
      el(
        "section",
        { className: "custom-drawer-section" },
        el("h3", { textContent: "ตราประทับสำเร็จรูป (คลิกเพื่อวาง)" }),
        builtinGrid
      ),
      el(
        "section",
        { className: "custom-drawer-section" },
        el("h3", { textContent: "สร้างตราประทับเอง" }),
        customText,
        customSub,
        colorRow,
        customBtnRow,
        this.#customStampsWrapEl
      ),
      el(
        "section",
        { className: "custom-drawer-section" },
        el("h3", { textContent: "ตั้งค่า Watermark (หน้าจอ + พิมพ์)" }),
        wmText,
        wmSub,
        el(
          "div",
          { className: "custom-inline-row" },
          el("label", { className: "custom-check-label" }, wmTiled, " เต็มหน้า"),
          el("label", { className: "custom-check-label" }, wmTime, " วัน-เวลา")
        ),
        wmRow
      )
    );
  }

  #renderCustomStamps() {
    if (!this.#customStampsWrapEl) {
      return;
    }
    this.#customStampsWrapEl.textContent = "";
    const list = getSavedCustomStamps();
    if (list.length === 0) {
      return;
    }
    for (const item of list) {
      const chip = el(
        "div",
        { className: "custom-bookmark-row" },
        el("button", {
          type: "button",
          className: "custom-bookmark-jump",
          textContent: item.text,
          onClick: async () => {
            try {
              await insertStampIntoPage(this.#app, item);
              this.#toolbar.showToast(`วาง "${item.text}" แล้ว`, "success");
            } catch (err) {
              this.#toolbar.showToast(err.message, "error");
            }
          },
        }),
        el("button", {
          type: "button",
          className: "custom-icon-delete",
          title: "ลบตราประทับ",
          textContent: "×",
          onClick: () => {
            deleteCustomStampPreset(item.id);
            this.#renderCustomStamps();
          },
        })
      );
      this.#customStampsWrapEl.append(chip);
    }
  }

  #buildPagesPanel() {
    const rangeInput = el("input", {
      type: "text",
      className: "custom-input",
      placeholder: "ระบุช่วงหน้า เช่น 1-3, 5",
    });

    const imageFilesInput = el("input", {
      type: "file",
      accept: "image/png,image/jpeg,image/webp",
      multiple: "multiple",
      className: "custom-file-input",
    });

    imageFilesInput.addEventListener("change", async evt => {
      const files = Array.from(evt.target.files || []);
      if (files.length === 0) {
        return;
      }
      try {
        this.#toolbar.showToast(
          `กำลังสร้าง PDF จากรูปภาพ ${files.length} ไฟล์...`,
          "info"
        );
        const bytes = await buildPdfFromImageFiles(files);
        await this.#app.open({ data: bytes, filename: "images-to-pdf.pdf" });
        this.#app.setTitleUsingUrl("images-to-pdf.pdf");
        this.#toolbar.showToast(
          `สร้าง PDF จากรูปภาพ ${files.length} หน้าสำเร็จ!`,
          "success"
        );
      } catch (err) {
        this.#toolbar.showToast(err.message, "error");
      } finally {
        imageFilesInput.value = "";
      }
    });

    return el(
      "div",
      { className: "custom-drawer-panel" },
      el(
        "section",
        { className: "custom-drawer-section" },
        el("h3", { textContent: "จัดเรียง / ลบ / รวมไฟล์ PDF" }),
        el("p", {
          className: "custom-drawer-hint",
          textContent:
            "เปิดแถบด้านข้างเพื่อลากสลับลำดับหน้า, เลือกหน้าเพื่อลบ หรือเพิ่มไฟล์ PDF อื่นมารวมกัน แล้วกดปุ่มบันทึกเอกสาร",
        }),
        el("button", {
          type: "button",
          className: "custom-action-btn is-primary",
          textContent: "เปิดโหมดจัดการหน้า (Page Organizer)",
          onClick: () => {
            openPageOrganizer(this.#app);
            this.#toolbar.showToast("เปิดแถบจัดการหน้าเรียบร้อย", "info");
          },
        })
      ),
      el(
        "section",
        { className: "custom-drawer-section" },
        el("h3", { textContent: "แยกเฉพาะหน้าที่ต้องการ (Split PDF)" }),
        rangeInput,
        el("button", {
          type: "button",
          className: "custom-action-btn",
          textContent: "แยกและดาวน์โหลด PDF ใหม่",
          onClick: async () => {
            if (!this.#permissions.state.allowDownload) {
              this.#toolbar.showToast("เอกสารนี้ไม่อนุญาตให้ดาวน์โหลด", "warning");
              return;
            }
            try {
              const res = await extractPagesByRange(
                this.#app,
                rangeInput.value
              );
              this.#toolbar.showToast(
                `แยก ${res.pages.length} หน้าเป็น "${res.filename}" แล้ว`,
                "success"
              );
            } catch (err) {
              this.#toolbar.showToast(err.message, "error");
            }
          },
        })
      ),
      el(
        "section",
        { className: "custom-drawer-section" },
        el("h3", { textContent: "แปลงรูปภาพหลายรูปเป็น PDF" }),
        el("p", {
          className: "custom-drawer-hint",
          textContent:
            "เลือกรูป PNG / JPG / WebP หลายไฟล์เพื่อรวมเป็น PDF เปิดใน Viewer ทันที",
        }),
        imageFilesInput
      )
    );
  }

  #buildExportPanel() {
    const addPageNumCheck = el("input", { type: "checkbox" });
    const includeWmCheck = el("input", {
      type: "checkbox",
      checked: "checked",
    });

    const formImportInput = el("input", {
      type: "file",
      accept: "application/json,.json",
      hidden: "hidden",
    });

    formImportInput.addEventListener("change", async evt => {
      const file = evt.target.files?.[0];
      if (!file) {
        return;
      }
      try {
        const text = await file.text();
        const { importedCount } = importFormValuesJson(this.#app, text);
        this.#toolbar.showToast(
          `นำเข้าค่าฟอร์ม ${importedCount} ช่องเรียบร้อยแล้ว`,
          "success"
        );
      } catch (err) {
        this.#toolbar.showToast(err.message, "error");
      } finally {
        formImportInput.value = "";
      }
    });

    const guardDownload = () => {
      if (!this.#permissions.state.allowDownload) {
        this.#toolbar.showToast("เอกสารนี้ไม่อนุญาตให้ดาวน์โหลด", "warning");
        return false;
      }
      return true;
    };

    const guardCopy = () => {
      if (!this.#permissions.state.allowCopy) {
        this.#toolbar.showToast("เอกสารนี้ไม่อนุญาตให้คัดลอกข้อความ", "warning");
        return false;
      }
      return true;
    };

    return el(
      "div",
      { className: "custom-drawer-panel" },
      el(
        "section",
        { className: "custom-drawer-section" },
        el("h3", { textContent: "บันทึกรูปภาพหน้าปัจจุบัน" }),
        el(
          "div",
          { className: "custom-btn-row" },
          el("button", {
            type: "button",
            className: "custom-action-btn",
            textContent: "ดาวน์โหลด PNG",
            onClick: async () => {
              if (!guardDownload()) {
                return;
              }
              try {
                const res = await exportCurrentPageImage(this.#app, {
                  format: "png",
                  watermark: this.#watermark.options,
                });
                this.#toolbar.showToast(
                  `บันทึก "${res.filename}" แล้ว`,
                  "success"
                );
              } catch (err) {
                this.#toolbar.showToast(err.message, "error");
              }
            },
          }),
          el("button", {
            type: "button",
            className: "custom-action-btn",
            textContent: "ดาวน์โหลด JPG",
            onClick: async () => {
              if (!guardDownload()) {
                return;
              }
              try {
                const res = await exportCurrentPageImage(this.#app, {
                  format: "jpeg",
                  watermark: this.#watermark.options,
                });
                this.#toolbar.showToast(
                  `บันทึก "${res.filename}" แล้ว`,
                  "success"
                );
              } catch (err) {
                this.#toolbar.showToast(err.message, "error");
              }
            },
          })
        )
      ),
      el(
        "section",
        { className: "custom-drawer-section" },
        el("h3", { textContent: "ส่งออก PDF แบบฝัง Watermark / Flatten" }),
        el("p", {
          className: "custom-drawer-hint",
          textContent:
            "ฝังลายน้ำ, ลายเซ็น, ข้อความที่แก้ไข และเลขหน้าลงเนื้อภาพของไฟล์ PDF จริง (ป้องกันแก้ซ้ำ/ก๊อปข้อความ)",
        }),
        el(
          "div",
          { className: "custom-inline-row" },
          el(
            "label",
            { className: "custom-check-label" },
            includeWmCheck,
            " ฝัง Watermark"
          ),
          el(
            "label",
            { className: "custom-check-label" },
            addPageNumCheck,
            " ใส่เลขหน้า"
          )
        ),
        el("button", {
          type: "button",
          className: "custom-action-btn is-primary",
          textContent: "สร้างและดาวน์โหลด Flattened PDF",
          onClick: async () => {
            if (!guardDownload()) {
              return;
            }
            try {
              this.#toolbar.showToast("กำลังสร้าง Flattened PDF...", "info");
              const res = await exportFlattenedPdf(this.#app, {
                watermark: includeWmCheck.checked
                  ? this.#watermark.options
                  : null,
                addPageNumber: addPageNumCheck.checked,
              });
              this.#toolbar.showToast(
                `บันทึก "${res.filename}" (${res.totalPages} หน้า) แล้ว`,
                "success"
              );
            } catch (err) {
              this.#toolbar.showToast(err.message, "error");
            }
          },
        })
      ),
      el(
        "section",
        { className: "custom-drawer-section" },
        el("h3", { textContent: "ดึงข้อความ (Extract Text)" }),
        el(
          "div",
          { className: "custom-btn-grid" },
          el("button", {
            type: "button",
            className: "custom-action-btn",
            textContent: "คัดลอกข้อความหน้านี้",
            onClick: async () => {
              if (!guardCopy()) {
                return;
              }
              try {
                const { text, charCount } = await extractDocumentText(
                  this.#app,
                  { scope: "current" }
                );
                await navigator.clipboard.writeText(text);
                this.#toolbar.showToast(
                  `คัดลอกข้อความ ${charCount} ตัวอักษรแล้ว`,
                  "success"
                );
              } catch (err) {
                this.#toolbar.showToast(err.message, "error");
              }
            },
          }),
          el("button", {
            type: "button",
            className: "custom-action-btn",
            textContent: "ส่งออก .txt (ทุกหน้า)",
            onClick: async () => {
              if (!guardCopy() || !guardDownload()) {
                return;
              }
              try {
                const { text } = await extractDocumentText(this.#app, {
                  scope: "all",
                });
                const base = (this.#app._docFilename || "document").replace(
                  /\.pdf$/i,
                  ""
                );
                downloadTextFile(text, `${base}.txt`);
                this.#toolbar.showToast(`ส่งออก "${base}.txt" แล้ว`, "success");
              } catch (err) {
                this.#toolbar.showToast(err.message, "error");
              }
            },
          })
        )
      ),
      el(
        "section",
        { className: "custom-drawer-section" },
        el("h3", { textContent: "ข้อมูลฟอร์ม (AcroForm JSON)" }),
        formImportInput,
        el(
          "div",
          { className: "custom-btn-row" },
          el("button", {
            type: "button",
            className: "custom-action-btn",
            textContent: "Export JSON",
            onClick: () => {
              if (!guardDownload()) {
                return;
              }
              try {
                const { filename, fieldCount } = exportFormValuesJson(
                  this.#app
                );
                this.#toolbar.showToast(
                  `ส่งออก "${filename}" (${fieldCount} ช่อง) แล้ว`,
                  "success"
                );
              } catch (err) {
                this.#toolbar.showToast(err.message, "error");
              }
            },
          }),
          el("button", {
            type: "button",
            className: "custom-action-btn",
            textContent: "Import JSON",
            onClick: () => formImportInput.click(),
          })
        )
      )
    );
  }
}

export { ToolsDrawerController };
