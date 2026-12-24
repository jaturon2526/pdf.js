# GEMINI.md — Custom PDF.js Viewer (`jaturon2526/pdf.js`)

เอกสารนี้บันทึกโครงสร้างโปรเจ็ค แนวทางการพัฒนา ระบบ Git/CI และข้อปฏิบัติในการติดตามผลการสแกน Sonar / CVE / CodeQL สำหรับโปรเจ็ค Custom PDF.js Viewer นี้

---

## 1. ภาพรวมโปรเจ็ค & Git Strategy

- **Personal Repo (`origin`)**: `https://github.com/jaturon2526/pdf.js` *(Public, Default Branch: `custom/main`)*
- **Upstream Repo (`upstream`)**: `https://github.com/mozilla/pdf.js`
- **Branch Policy**:
  - `master` — คงไว้ตรงกับ `upstream/master` เสมอ ห้าม commit งาน custom ลงตรงนี้
  - `custom/main` — branch หลักสำหรับพัฒนาต่อยอดและ deploy
- **การดึงอัปเดตจาก Mozilla (Upstream Sync)**:
  ```bash
  git fetch upstream
  git checkout master && git merge --ff-only upstream/master && git push origin master
  git checkout custom/main && git merge upstream/master
  npx gulp lint && npx gulp generic
  ```

---

## 2. สถาปัตยกรรมแบบ Minimal-Conflict

เพื่อให้อัปเดตตาม Mozilla upstream ได้โดยแทบไม่เกิด merge conflict **โค้ดปรับแต่งทั้งหมดต้องอยู่ใน `web/custom/` และ `examples/custom-host-demo/`** โดยแตะไฟล์ต้นฉบับของ Mozilla เพียง **2 จุด**:

1. `web/genericcom.js` (`initCom(app)`): เรียก `initCustomViewer(app)` เมื่อไม่ใช่ `TESTING`
2. `web/viewer.css`: `@import url(custom/theme.css);` (ถูก inline อัตโนมัติตอน `npx gulp generic` และผ่าน CSP `style-src 'self'`)

### โครงสร้างโมดูลใน `web/custom/`
| ไฟล์ | หน้าที่ |
|---|---|
| `web/custom/index.js` | Entry point, เชื่อมทุกโมดูล, postMessage handlers และ `window.PDFViewerCustom` |
| `web/custom/config.js` | ตั้งค่าเริ่มต้นภาษาไทย (`th`), `defaultZoomValue`, `enableSplitMerge`, URL Query Params |
| `web/custom/bridge.js` | `IframeBridge` สำหรับสื่อสาร `<iframe>` ↔ Host App ผ่าน `postMessage` + Origin validation |
| `web/custom/permissions.js` | ควบคุมสิทธิ์ `allowDownload`, `allowPrint`, `allowCopy`, `allowOpenFile` |
| `web/custom/toolbar.js` | ธีม Light/Dark/Auto, Brand Badge, ซ่อน/แสดงปุ่ม Toolbar, ปุ่ม "บันทึกเอกสาร", Toast |
| `web/custom/watermark.js` | Dynamic SVG Watermark บนทุกหน้า (หน้าจอ + พิมพ์ผ่าน `#printContainer .printedPage`) |
| `web/custom/annotations.js` | ติดตาม `isDirty`, สลับ Editor Mode, ส่งออกไฟล์ (`saveDocument` / `extractPages`) |
| `web/custom/reading_ux.js` | โหมดกระดาษ (Normal/Sepia/Dark-Paper/High-Contrast), Preset Modes, Progress Bar, Bookmarks (`localStorage`) |
| `web/custom/stamps.js` | คลังตราประทับไทยสำเร็จรูป + สร้าง/บันทึกตราประทับเอง (วางผ่าน `StampEditor` native) |
| `web/custom/page_tools.js` | Page Organizer (`enableSplitMerge`) + Split PDF ตามช่วงหน้า (`extractPages`) |
| `web/custom/export_tools.js` | Export PNG/JPG, Flattened/Watermarked PDF (pure-JS PDF builder), Images-to-PDF, Extract Text, AcroForm JSON, Read Aloud (TTS) |
| `web/custom/tools_drawer.js` | แผงเครื่องมือ slide-over 4 แท็บ (`การอ่าน`, `ตราประทับ`, `จัดการหน้า`, `ส่งออก`) |
| `web/custom/theme.css` | Styles & CSS Custom Properties สำหรับธีม, แผงเครื่องมือ, Copy Protection และ Print Watermark |

### Host SDK & Demo (`examples/custom-host-demo/`)
- `pdf-viewer-client.js`: Promise-based Frontend SDK (`PDFViewerClient`) สำหรับควบคุม iframe Viewer
- `index.html`: หน้า Host Demo ครบทุกฟีเจอร์ (100% Frontend ไม่ต้องมี Backend)
- `compare.html`: หน้าเปรียบเทียบ PDF 2 ฝั่ง (Side-by-Side) ซิงค์เลขหน้าและซูมอัตโนมัติ

---

## 3. คำสั่งพัฒนา Build และตรวจสอบในเครื่อง

```bash
# รัน dev server (http://localhost:8888)
npx gulp server
# - Host Demo:  http://localhost:8888/examples/custom-host-demo/index.html
# - Compare:    http://localhost:8888/examples/custom-host-demo/compare.html
# - Viewer:     http://localhost:8888/web/viewer.html

# ตรวจสอบโค้ดและ Build ก่อน push ทุกครั้ง
npx gulp lint           # ESLint, Prettier, Stylelint, License headers, chmod, BOM
npx gulp generic        # Build production viewer -> build/generic/
npx gulp minified       # Build minified library  -> build/minified/
```

**กฎสำคัญด้าน Code Style**:
- ไฟล์ `.js`, `.mjs`, `.css` ใน `web/` และ `examples/` ทุกไฟล์ต้องมี Apache-2.0 header (`/* Copyright 2026 Mozilla Foundation ...`) และไฟล์ `.html` ใน `examples/` ต้องมี HTML license header เพื่อให้ผ่าน `lint-licenses`
- ห้ามใช้ `innerHTML` กับข้อมูล dynamic (ติด `eslint-plugin-no-unsanitized`) ให้ใช้ `document.createElement` / `textContent`
- ห้ามใช้ inline `style="..."` ใน HTML หรือ `<style>` tag ใน Viewer (ติด CSP `style-src 'self'` ใน `build/generic/web/viewer.html`) ให้ใช้ CSSOM (`el.style.*`) หรือคลาสใน `web/custom/theme.css`

---

## 4. ระบบ CI, Sonar และ CVE Scanning

### Workflows ที่ใช้งานบน GitHub Actions
| Workflow | ไฟล์ | หน้าที่ |
|---|---|---|
| **Custom Viewer CI** | `.github/workflows/custom-ci.yml` | รัน `gulp lint`, `gulp generic`, `gulp minified`, smoke-check custom bundle และอัปโหลด artifact `custom-pdfjs-viewer` |
| **Security & CVE Scan** | `.github/workflows/security-cve.yml` | รัน **Trivy** (vuln, secret, misconfig → อัปโหลด SARIF เข้า GitHub Security tab) + **npm audit** summary (ทุก push/PR และทุกวันจันทร์) |
| **SonarCloud Analysis** | `.github/workflows/sonar.yml` | สแกนคุณภาพโค้ด/Security Hotspot บน SonarCloud ด้วย `sonar-project.properties` (ใช้ Secret `SONAR_TOKEN`) |
| **CodeQL** | `.github/workflows/codeql.yml` | SAST ของ GitHub สำหรับ JavaScript |
| **Dependabot** | `.github/dependabot.yml` | แจ้งอัปเดตแพ็กเกจ `npm` และ `github-actions` รายสัปดาห์ |

### Local SonarQube (Docker)
```bash
# เปิด SonarQube ที่ http://localhost:9000
docker compose -f docker-compose.sonar.yml up -d sonarqube

# สั่งสแกนโค้ดด้วย container scanner
SONAR_TOKEN=squ_your_token docker compose -f docker-compose.sonar.yml --profile scan run --rm sonar-scanner
```

### Production Deploy ด้วย Docker & Docker Compose
- ไฟล์ที่เกี่ยวข้อง: `Dockerfile` (multi-stage: `node:24-alpine` → `nginxinc/nginx-unprivileged:1.27-alpine` non-root), `docker/nginx.conf`, `docker-compose.yml`, `.dockerignore`
```bash
# Build และรัน production viewer (ค่าเริ่มต้นพอร์ต 8080, เปลี่ยนได้ด้วย PDF_VIEWER_PORT)
docker compose up -d --build

# URLs ที่เปิดใช้งานได้ทันที:
# - Viewer:     http://localhost:8080/        (redirect ไป /web/viewer.html)
# - Host Demo:  http://localhost:8080/demo    (redirect ไป /examples/custom-host-demo/index.html)
# - Compare:    http://localhost:8080/compare (redirect ไป /examples/custom-host-demo/compare.html)
# - Health:     http://localhost:8080/healthz

# หยุดและลบ container
docker compose down
```

---

## 5. ข้อปฏิบัติบังคับ: การติดตามผลสแกนและแก้ไขปัญหา (Scan Follow-Up Policy)

**ทุกครั้งที่มีการ push โค้ด, ปรับแก้ฟีเจอร์, หรืออัปเดต dependencies ต้องติดตามผลการสแกนทั้งหมดเสมอ และแก้ไขทันทีหากพบความผิดพลาดหรือช่องโหว่:**

1. **ตรวจสอบสถานะ GitHub Actions หลัง push ทุกครั้ง**:
   ```bash
   gh run list -R jaturon2526/pdf.js --branch custom/main --limit 10
   # หากมี workflow ล้มเหลว ให้ดู log ทันที:
   gh run view <run-id> --log-failed -R jaturon2526/pdf.js
   ```
2. **ติดตามผล CVE / Code Scanning / Dependabot**:
   ```bash
   # สแกน CVE ในเครื่อง
   npm audit

   # ดูผลแจ้งเตือนความปลอดภัยจาก Trivy / CodeQL บน GitHub
   gh api repos/jaturon2526/pdf.js/code-scanning/alerts --jq '.[] | select(.state=="open") | {tool: .tool.name, severity: .rule.security_severity_level, rule: .rule.id, path: .most_recent_instance.location.path}'

   # ดู Dependabot alerts / PRs
   gh pr list -R jaturon2526/pdf.js --label dependencies
   ```
3. **เกณฑ์การจัดการผลสแกน**:
   - **Workflow Error / Build / Lint / Smoke-check Fail**: แก้ไขทันทีจนทุก workflow หลัก (`Custom Viewer CI`, `Lint`, `Types tests`, `Security & CVE Scan`, `CodeQL`, `SonarCloud Analysis`) ผ่านสถานะ `success`
   - **Runtime CVE หรือ Secret Leak หรือ CodeQL/Sonar Security Hotspot ระดับ High/Critical**: แก้ไขทันที ห้ามปล่อยค้าง
   - **DevDependency CVE (เช่น `svglint`, `babel-plugin-istanbul`)**: ประเมินผลกระทบ (ยืนยันว่าไม่เข้า bundle production) และติดตามอัปเดตผ่าน Dependabot / upstream sync
