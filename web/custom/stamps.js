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

const CUSTOM_STAMPS_STORAGE_KEY = "pdfjs.custom.stamps";

const BUILTIN_STAMP_PRESETS = Object.freeze([
  {
    id: "approved",
    text: "อนุมัติแล้ว",
    color: "#15803d",
    includeDate: true,
  },
  {
    id: "certified",
    text: "สำเนาถูกต้อง",
    color: "#1d4ed8",
    includeDate: true,
  },
  {
    id: "urgent",
    text: "ด่วนมาก",
    color: "#dc2626",
    includeDate: false,
  },
  {
    id: "confidential",
    text: "เอกสารลับ",
    color: "#991b1b",
    includeDate: false,
  },
  {
    id: "draft",
    text: "ฉบับร่าง (DRAFT)",
    color: "#b45309",
    includeDate: true,
  },
  {
    id: "paid",
    text: "ชำระเงินแล้ว",
    color: "#0f766e",
    includeDate: true,
  },
]);

function formatThaiDate() {
  return new Date().toLocaleDateString("th-TH", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
}

function renderStampToPngBlob({
  text = "อนุมัติแล้ว",
  subtext = "",
  color = "#15803d",
  includeDate = true,
} = {}) {
  const mainText = String(text).trim() || "STAMP";
  const secondLine =
    subtext.trim() || (includeDate ? `วันที่ ${formatThaiDate()}` : "");

  const scale = 2;
  const paddingX = 28;
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d");

  const mainFont =
    '700 30px "Sarabun", "Noto Sans Thai", system-ui, sans-serif';
  const subFont = '500 17px "Sarabun", "Noto Sans Thai", system-ui, sans-serif';

  ctx.font = mainFont;
  const mainWidth = ctx.measureText(mainText).width;
  ctx.font = subFont;
  const subWidth = secondLine ? ctx.measureText(secondLine).width : 0;

  const logicalWidth = Math.max(
    190,
    Math.ceil(Math.max(mainWidth, subWidth)) + paddingX * 2
  );
  const logicalHeight = secondLine ? 96 : 68;

  canvas.width = logicalWidth * scale;
  canvas.height = logicalHeight * scale;
  ctx.scale(scale, scale);

  // Translucent background tint.
  ctx.fillStyle = "rgb(255 255 255 / 0.82)";
  ctx.beginPath();
  ctx.roundRect(4, 4, logicalWidth - 8, logicalHeight - 8, 10);
  ctx.fill();

  // Outer rubber-stamp border.
  ctx.strokeStyle = color;
  ctx.lineWidth = 3.5;
  ctx.beginPath();
  ctx.roundRect(4, 4, logicalWidth - 8, logicalHeight - 8, 10);
  ctx.stroke();

  // Inner dashed border.
  ctx.lineWidth = 1.25;
  ctx.setLineDash([4, 3]);
  ctx.beginPath();
  ctx.roundRect(9, 9, logicalWidth - 18, logicalHeight - 18, 6);
  ctx.stroke();
  ctx.setLineDash([]);

  // Main label.
  ctx.fillStyle = color;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.font = mainFont;
  ctx.fillText(
    mainText,
    logicalWidth / 2,
    secondLine ? logicalHeight * 0.39 : logicalHeight / 2
  );

  if (secondLine) {
    ctx.font = subFont;
    ctx.fillText(secondLine, logicalWidth / 2, logicalHeight * 0.72);
  }

  return new Promise((resolve, reject) => {
    canvas.toBlob(blob => {
      if (blob) {
        resolve(blob);
      } else {
        reject(new Error("ไม่สามารถสร้างรูปตราประทับได้"));
      }
    }, "image/png");
  });
}

async function insertStampIntoPage(app, stampOptions = {}) {
  if (!app.pdfDocument) {
    throw new Error("กรุณาเปิดไฟล์ PDF ก่อนวางตราประทับ");
  }

  const uiManager = app.pdfViewer?._layerProperties?.annotationEditorUIManager;
  if (!uiManager) {
    throw new Error("Annotation Editor ยังไม่พร้อมใช้งาน");
  }

  const blob = await renderStampToPngBlob(stampOptions);
  const filename = `stamp-${Date.now()}.png`;
  const bitmapFile = new File([blob], filename, { type: "image/png" });
  const pageIndex = Math.max(0, (app.page || 1) - 1);

  return new Promise((resolve, reject) => {
    const placeStamp = () => {
      const layer = uiManager.getLayer(pageIndex);
      if (!layer) {
        reject(new Error("ไม่พบเลเยอร์ของหน้าปัจจุบัน กรุณาลองใหม่อีกครั้ง"));
        return;
      }
      layer.addNewEditor({ bitmapFile });
      resolve({ page: pageIndex + 1, filename });
    };

    if (uiManager.getMode() !== AnnotationEditorType.STAMP) {
      app.eventBus.dispatch("switchannotationeditormode", {
        source: app,
        mode: AnnotationEditorType.STAMP,
      });
      // Allow layer activation to complete before inserting the stamp.
      setTimeout(placeStamp, 80);
    } else {
      placeStamp();
    }
  });
}

function getSavedCustomStamps() {
  try {
    const raw = localStorage.getItem(CUSTOM_STAMPS_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveCustomStampPreset(preset) {
  const list = getSavedCustomStamps();
  const next = {
    id: `custom-${Date.now()}`,
    text: String(preset.text || "").trim(),
    subtext: String(preset.subtext || "").trim(),
    color: preset.color || "#1d4ed8",
    includeDate: Boolean(preset.includeDate),
  };
  if (!next.text) {
    return list;
  }
  list.unshift(next);
  const trimmed = list.slice(0, 12);
  try {
    localStorage.setItem(CUSTOM_STAMPS_STORAGE_KEY, JSON.stringify(trimmed));
  } catch {}
  return trimmed;
}

function deleteCustomStampPreset(id) {
  const list = getSavedCustomStamps().filter(item => item.id !== id);
  try {
    localStorage.setItem(CUSTOM_STAMPS_STORAGE_KEY, JSON.stringify(list));
  } catch {}
  return list;
}

export {
  BUILTIN_STAMP_PRESETS,
  deleteCustomStampPreset,
  getSavedCustomStamps,
  insertStampIntoPage,
  renderStampToPngBlob,
  saveCustomStampPreset,
};
