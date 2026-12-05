/**
 * Dựng file PDF hướng dẫn sử dụng (cho sale và người hướng dẫn).
 *   node docs/huong-dan-su-dung/build.mjs
 * Ảnh chụp màn hình đặt trong thư mục anh/ đúng tên file ghi ở từng hình. Thiếu ảnh nào thì chỗ đó hiện khung "Ảnh sẽ bổ sung"
 * và lệnh này in ra danh sách ảnh còn thiếu. Thêm ảnh xong chạy lại lệnh là có PDF mới. Cần Microsoft Edge (để in ra PDF).
 */
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const DIR = path.dirname(fileURLToPath(import.meta.url));
const OUT_HTML = path.join(DIR, "huong-dan.html");
const OUT_PDF = path.join(DIR, "Huong-dan-su-dung-he-thong-Truong-Minh.pdf");
const SITE = "https://truongminh.activate.vn";
const UPDATED = "04/12/2026";

const missing = [];

/** Hình chụp màn hình có đánh số. marks: [[số, x%, y%], ...] tính theo khung ảnh. Thiếu file thì hiện khung chờ bổ sung. */
function fig({ file, cap, need, marks = [], boxes = [], cls = "" }) {
  if (!fs.existsSync(path.join(DIR, "anh", file))) {
    missing.push(`${file}: ${need}`);
    return `<figure class="fig ph ${cls}"><div class="phbox"><b>Ảnh sẽ bổ sung</b><span>${need}</span><i>anh/${file}</i></div><figcaption>${cap}</figcaption></figure>`;
  }
  const m = marks.map(([n, x, y]) => `<span class="mk" style="left:${x}%;top:${y}%">${n}</span>`).join("");
  const b = boxes.map(([x, y, w, h]) => `<span class="bx" style="left:${x}%;top:${y}%;width:${w}%;height:${h}%"></span>`).join("");
  return `<figure class="fig ${cls}"><div class="shot"><img src="anh/${file}" alt="">${b}${m}</div><figcaption>${cap}</figcaption></figure>`;
}

/** Hình minh họa một đoạn chat Zalo. msgs: [["me" | "bot" | "kh", tên, nội dung], ...] */
function chat({ title, sub, msgs, cap }) {
  const rows = msgs.map(([side, who, text]) => `<div class="msg ${side}"><span class="who">${who}</span>${text}</div>`).join("");
  return `<figure class="fig"><div class="zalo"><div class="zh"><span class="av">${title.slice(0, 1)}</span><div><b>${title}</b><i>${sub}</i></div></div><div class="zb">${rows}</div></div><figcaption>${cap}</figcaption></figure>`;
}

const pill = (role) => ({ admin: `<span class="pill admin">Quản trị viên</span>`, sale: `<span class="pill sale">Sale</span>`, mkt: `<span class="pill mkt">Marketing</span>` })[role];
const k = (s) => `<span class="k">${s}</span>`;
const m = (...p) => `<b class="m">${p.join(" › ")}</b>`;
const part = (n, title, who, lead) => `<header class="part"><span class="pn">${n}</span><div><h1>${title}</h1><p>${lead}</p></div><div class="for">Dành cho<br>${who}</div></header>`;

const html = `<!doctype html>
<html lang="vi">
<head>
<meta charset="utf-8">
<title>Hướng dẫn sử dụng hệ thống Ảnh mẫu in logo và Bot Zalo</title>
<style>
  @page { size: A4; margin: 14mm 14mm 16mm; @bottom-center { content: counter(page); font: 9pt "Segoe UI", Arial, sans-serif; color: #8a8a8f; } }
  @page :first { margin: 0; @bottom-center { content: none; } }
  * { box-sizing: border-box; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  html { font: 10.4pt/1.5 "Segoe UI", Arial, sans-serif; color: #1c1c1f; }
  body { margin: 0; }
  h1, h2, h3, p, ol, ul, figure, table { margin: 0; }
  :root { --red: #c8102e; --ink: #1c1c1f; --mute: #62626b; --line: #e2e2e7; --soft: #f5f5f7; --blue: #0b63c4; --green: #1f7a3d; }

  /* Bìa */
  .cover { height: 297mm; padding: 34mm 24mm 22mm; color: #fff; display: flex; flex-direction: column; background: radial-gradient(120% 80% at 0% 0%, #5a0f1c 0%, #1a0b0e 45%, #0b0b0d 100%); break-after: page; }
  .cover .tag { align-self: flex-start; border: 1px solid #ffffff55; border-radius: 99px; padding: 2mm 5mm; font-size: 8.5pt; letter-spacing: .18em; color: #e9e9ee; }
  .cover h1 { font-size: 33pt; line-height: 1.15; margin-top: 16mm; font-weight: 700; }
  .cover h1 span { color: #b9b9c2; }
  .cover .sub { font-size: 14pt; color: #d6d6dd; margin-top: 7mm; }
  .cover ul { list-style: none; padding: 0; margin-top: 16mm; display: flex; flex-direction: column; gap: 4.5mm; font-size: 12pt; }
  .cover li { display: flex; gap: 4mm; align-items: center; }
  .cover li::before { content: "✓"; display: inline-flex; width: 6.4mm; height: 6.4mm; border-radius: 1.6mm; background: var(--red); align-items: center; justify-content: center; font-size: 10pt; font-weight: 700; }
  .cover .foot { margin-top: auto; font-size: 9.5pt; color: #b9b9c2; display: flex; justify-content: space-between; border-top: 1px solid #ffffff2a; padding-top: 5mm; }

  /* Khung chung */
  .part { display: flex; gap: 5mm; align-items: center; border-bottom: 2.5px solid var(--red); padding-bottom: 3.5mm; margin-bottom: 5mm; break-before: page; break-after: avoid; }
  .part.first { break-before: auto; }
  .part .pn { flex: none; width: 13mm; height: 13mm; border-radius: 3mm; background: var(--red); color: #fff; font-size: 20pt; font-weight: 700; display: flex; align-items: center; justify-content: center; }
  .part h1 { font-size: 17pt; line-height: 1.2; }
  .part p { color: var(--mute); font-size: 9.8pt; margin-top: .6mm; }
  .part > div:nth-child(2) { flex: 1; }
  .part .for { flex: none; text-align: right; font-size: 8pt; color: var(--mute); line-height: 1.9; }
  h2 { font-size: 12.4pt; margin: 5mm 0 2mm; break-after: avoid; display: flex; align-items: center; gap: 2.5mm; }
  h2 .no { flex: none; background: var(--ink); color: #fff; border-radius: 99px; font-size: 8.6pt; padding: .4mm 3mm; font-weight: 600; white-space: nowrap; }
  h3 { font-size: 10.6pt; margin: 3.5mm 0 1.2mm; break-after: avoid; }
  p + p { margin-top: 1.6mm; }
  .lead { color: var(--mute); }

  .pill { display: inline-block; border-radius: 99px; padding: .2mm 2.8mm; font-size: 8.2pt; font-weight: 600; color: #fff; white-space: nowrap; }
  .pill.admin { background: var(--red); } .pill.sale { background: var(--blue); } .pill.mkt { background: var(--green); }
  .k { font-family: Consolas, "Courier New", monospace; font-size: 9.2pt; background: #eef1f6; border: 1px solid #dfe3ec; border-radius: 1.2mm; padding: 0 1.4mm; white-space: pre-wrap; }
  .m { font-weight: 600; white-space: nowrap; }

  ol.steps { list-style: none; padding: 0; counter-reset: s; display: flex; flex-direction: column; gap: 1.5mm; }
  ol.steps > li { counter-increment: s; position: relative; padding-left: 8mm; break-inside: avoid; }
  ol.steps > li::before { content: counter(s); position: absolute; left: 0; top: .5mm; width: 5.4mm; height: 5.4mm; border-radius: 50%; background: var(--red); color: #fff; font-size: 8.4pt; font-weight: 700; display: flex; align-items: center; justify-content: center; }
  ul.dots { padding-left: 5mm; display: flex; flex-direction: column; gap: 1mm; }
  ul.dots li { break-inside: avoid; }

  .note { border-left: 3px solid #e0a100; background: #fff8e1; padding: 2.2mm 3.5mm; border-radius: 0 1.5mm 1.5mm 0; margin-top: 2.5mm; font-size: 9.7pt; break-inside: avoid; }
  .note.red { border-color: var(--red); background: #fdecee; }
  .note b:first-child { margin-right: 1mm; }

  table.t { width: 100%; border-collapse: collapse; font-size: 9.6pt; margin-top: 2mm; }
  table.t th { text-align: left; background: var(--ink); color: #fff; padding: 1.8mm 2.6mm; font-weight: 600; font-size: 9.2pt; }
  table.t td { padding: 1.8mm 2.6mm; border-bottom: 1px solid var(--line); vertical-align: top; }
  table.t tr { break-inside: avoid; }
  table.t tr:nth-child(even) td { background: #fafafb; }
  table.t td:first-child { font-weight: 600; }
  table.t.plain td:first-child { font-weight: 400; }

  .cols { display: grid; grid-template-columns: 1fr 1fr; gap: 5mm; align-items: start; }
  .cols.w64 { grid-template-columns: 1.15fr 1fr; }
  .cols.w46 { grid-template-columns: 1fr 1.15fr; }
  .card { border: 1px solid var(--line); border-radius: 2.5mm; padding: 2.4mm 3.4mm; break-inside: avoid; font-size: 9.5pt; line-height: 1.42; }
  .card ul.dots { gap: .5mm; }
  .tight .cols { gap: 3.5mm; }
  table.t.sm { font-size: 9.1pt; } table.t.sm td { padding: 1.3mm 2.4mm; }
  .card h3 { margin-top: 0; }

  /* Sơ đồ */
  .flow { display: grid; grid-template-columns: 1fr auto 1fr auto 1fr auto 1fr; gap: 2mm; align-items: stretch; margin: 3mm 0; }
  .flow .b { border: 1px solid var(--line); border-radius: 2.5mm; padding: 2.6mm 3mm; background: var(--soft); font-size: 9.2pt; }
  .flow .b b { display: block; font-size: 10pt; margin-bottom: .6mm; }
  .flow .b.hi { background: #fdecee; border-color: #f2b9c1; }
  .flow .a { align-self: center; color: var(--red); font-size: 15pt; font-weight: 700; }
  .locks { display: grid; grid-template-columns: 1fr auto 1fr auto 1fr auto 1fr; gap: 2mm; align-items: stretch; margin: 2.5mm 0; }
  .locks .b { border: 1px solid var(--line); border-radius: 2.5mm; padding: 2.4mm 3mm; font-size: 9.2pt; }
  .locks .b b { display: block; }
  .locks .b.ok { background: #e9f6ed; border-color: #b9dfc4; display: flex; align-items: center; font-weight: 600; }
  .locks .a { align-self: center; font-weight: 700; color: var(--mute); }

  /* Hình */
  .fig { margin: 3mm 0 1mm; break-inside: avoid; }
  .fig figcaption { font-size: 8.6pt; color: var(--mute); margin-top: 1.4mm; }
  .fig figcaption b { color: var(--ink); }
  .shot { position: relative; border: 1px solid #cfcfd6; border-radius: 2mm; overflow: hidden; box-shadow: 0 1mm 3mm #0000001a; line-height: 0; }
  .shot img { width: 100%; display: block; }
  .mk { position: absolute; transform: translate(-50%, -50%); width: 6mm; height: 6mm; border-radius: 50%; background: var(--red); color: #fff; font: 700 9pt/1 "Segoe UI", Arial, sans-serif; display: flex; align-items: center; justify-content: center; border: .5mm solid #fff; box-shadow: 0 .4mm 1.4mm #00000066; }
  .bx { position: absolute; border: .7mm solid var(--red); border-radius: 1.4mm; box-shadow: 0 0 0 .3mm #ffffffaa; }
  .phbox { border: 1.5px dashed #b9b9c4; border-radius: 2mm; background: repeating-linear-gradient(135deg, #fafafb 0 3mm, #f3f3f6 3mm 6mm); min-height: 30mm; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: .6mm; text-align: center; padding: 3mm 6mm; color: var(--mute); font-size: 9.2pt; }
  .phbox b { color: var(--red); font-size: 9.6pt; letter-spacing: .04em; text-transform: uppercase; }
  .phbox i { font-size: 7.8pt; font-family: Consolas, monospace; font-style: normal; color: #9a9aa3; }
  .fig.tall .phbox { min-height: 62mm; }

  /* Minh họa chat Zalo */
  .zalo { border: 1px solid #cdd6e3; border-radius: 2.5mm; overflow: hidden; background: #e7edf5; font-size: 9.2pt; }
  .zh { display: flex; gap: 2.5mm; align-items: center; background: #0a68d8; color: #fff; padding: 2mm 3mm; }
  .zh .av { width: 7mm; height: 7mm; border-radius: 50%; background: #ffffff33; display: flex; align-items: center; justify-content: center; font-weight: 700; }
  .zh b { display: block; font-size: 9.6pt; line-height: 1.2; } .zh i { font-style: normal; font-size: 7.8pt; opacity: .85; }
  .zb { display: flex; flex-direction: column; gap: 1.8mm; padding: 3mm; }
  .msg { max-width: 82%; background: #fff; border-radius: 2.4mm; padding: 1.6mm 2.6mm; line-height: 1.4; box-shadow: 0 .3mm .8mm #0000001a; }
  .msg .who { display: block; font-size: 7.6pt; font-weight: 700; color: #0a68d8; }
  .msg.me { align-self: flex-end; background: #d5e9ff; } .msg.me .who { color: #20548f; }
  .msg.kh .who { color: #8a5a00; }
  .msg .img { display: inline-flex; gap: 1mm; margin-top: 1mm; }
  .msg .img span { width: 13mm; height: 9mm; border-radius: 1mm; background: linear-gradient(135deg, #c9ccd4, #eceef2); border: 1px solid #b9bcc6; display: inline-flex; align-items: center; justify-content: center; font-size: 6.6pt; color: #666; }
  .tagb { color: #0a68d8; font-weight: 600; }

  .menu td:nth-child(2) { width: 22mm; text-align: center; } .menu td:nth-child(3), .menu td:nth-child(4) { width: 22mm; text-align: center; }
  .yes { color: var(--green); font-weight: 700; } .no { color: #b3b3bb; }
  .small { font-size: 9.2pt; }
</style>
</head>
<body>

<section class="cover">
  <span class="tag">XƯỞNG TRƯỜNG MINH · TÀI LIỆU NỘI BỘ</span>
  <h1>Hướng dẫn sử dụng<br>hệ thống Ảnh mẫu in logo<br><span>và Bot Zalo</span></h1>
  <p class="sub">Bản rút gọn cho Sale và người hướng dẫn</p>
  <ul>
    <li>Ai được xem gì, làm gì</li>
    <li>Cài đặt lần đầu: tạo tài khoản, tạo và kết nối bot Zalo</li>
    <li>Ra lệnh cho bot trong nhóm khách và khi nhắn riêng</li>
    <li>Thao tác trên web: tạo ảnh mẫu, báo giá, hộp thư</li>
    <li>Lưu ý khi sử dụng và cách xử lý sự cố</li>
  </ul>
  <div class="foot"><span>Địa chỉ hệ thống: ${SITE}</span><span>Cập nhật ${UPDATED}</span></div>
</section>

<!-- ============ MỞ ĐẦU ============ -->
<header class="part first"><span class="pn">0</span><div><h1>Đọc trong 1 phút</h1><p>Hệ thống làm gì và bạn cần đọc phần nào.</p></div></header>

<p>Hệ thống giúp xưởng <b>dựng ảnh mẫu logo trên chất liệu bằng AI</b>, <b>tính giá sản xuất</b> và <b>gửi cho khách qua Zalo</b>. Có hai cách dùng: bấm trên web, hoặc ra lệnh cho <b>bot Zalo</b> ngay trong nhóm khách.</p>

<div class="flow">
  <div class="b"><b>1. Bạn ra lệnh</b>Tag bot trong nhóm Zalo, nhắn riêng cho bot, hoặc bấm trên web.</div><span class="a">→</span>
  <div class="b hi"><b>2. Bot nhận việc</b>Hỏi lại khi thiếu thông tin, chờ bạn nhắn “ok” với việc tốn lượt.</div><span class="a">→</span>
  <div class="b"><b>3. Hệ thống làm</b>Tra khách, tạo ảnh, tính giá, đúng như bạn tự bấm trên web.</div><span class="a">→</span>
  <div class="b"><b>4. Trả kết quả</b>Ảnh và câu trả lời về đúng cuộc chat bạn vừa nhắn.</div>
</div>

<div class="note red"><b>Ba điều phải nhớ.</b> (1) Bot chỉ làm việc cho nhân viên đã ghép nối, <b>bot không tự trả lời khách</b>. (2) Việc bot làm được tính cho bạn, kể cả hạn mức tạo ảnh trong ngày. (3) Ảnh tạo trên web <b>không tự gửi</b> vào nhóm: muốn gửi thì tag bot hoặc tự gửi.</div>

<h2>Bạn cần đọc phần nào</h2>
<table class="t">
  <tr><th style="width:44mm">Bạn là</th><th>Đọc</th><th style="width:62mm">Ghi chú</th></tr>
  <tr><td>${pill("sale")}</td><td>Phần 1, Phần 3, Phần 4, Phần 5</td><td>Bỏ qua Phần 2 (việc của quản trị viên).</td></tr>
  <tr><td>${pill("admin")}<br>và người hướng dẫn</td><td>Toàn bộ tài liệu</td><td>Phần 2 chỉ tài khoản quản trị viên làm được.</td></tr>
  <tr><td>${pill("mkt")}</td><td>Phần 1, Phần 3, Phần 4</td><td>Dùng như Sale, thêm nhóm Lead Facebook.</td></tr>
</table>

<!-- ============ PHẦN 1 ============ -->
${part(1, "Ai được xem gì, làm gì", `${pill("admin")} ${pill("mkt")} ${pill("sale")}`, "Mỗi tài khoản có một vai trò. Vai trò quyết định menu bạn thấy và việc bạn làm được.")}

<h2>Ba vai trò trên web</h2>
<table class="t">
  <tr><th style="width:27mm">Vai trò</th><th>Xem được</th><th style="width:66mm">Thao tác được</th></tr>
  <tr><td>${pill("sale")}</td><td>Trang chính, Khách hàng, Lịch sử · Hộp thư Zalo, Kịch bản chăm sóc, Hướng dẫn Zalo · Lead · Kiến thức xưởng · Báo giá sản xuất, Hàng chờ đo · Mẫu Pinterest.<br><span class="lead">Xem được dữ liệu của mọi người.</span></td><td>Tạo ảnh mẫu, báo giá, trả lời hộp thư, đăng bài chăm sóc.<br><b>Chỉ sửa và thêm</b> cho khách mình tạo hoặc mình phụ trách; chỉ sửa phiên và ảnh do mình tạo. Có hạn mức lượt tạo ảnh mỗi ngày.</td></tr>
  <tr><td>${pill("mkt")}</td><td>Như Sale, thêm nhóm <b>Lead Facebook</b> (Thống kê Lead, Hàng chờ trả lời, Bài đăng, Nhóm, Mẫu câu &amp; Fanpage) và mục <b>Kết nối</b> (phần tiện ích Facebook).</td><td>Như Sale, thêm việc quản lý bài đăng, nhóm và mẫu câu của Lead Facebook.</td></tr>
  <tr><td>${pill("admin")}</td><td>Toàn bộ menu, thêm: Cài đặt Zalo, Thông tin doanh nghiệp, Thiết lập báo giá, Chất liệu, Trang mẫu, Kiểu thiết kế, Prompt, Người dùng, Cấu hình, Kết nối, Thống kê, Nhật ký hoạt động.</td><td><b>Toàn quyền</b>: tạo và khóa tài khoản, kết nối bot, đặt quyền dùng bot, sửa mọi dữ liệu và cấu hình, xem giá vốn.</td></tr>
</table>

<h2>Quyền khi dùng bot Zalo</h2>
<p>Một lệnh gửi cho bot chỉ chạy khi <b>cả ba lớp cùng cho phép</b>. Thiếu một lớp, bot sẽ nói rõ là không làm được. Quản trị viên đổi quyền là có hiệu lực ngay.</p>
<div class="locks">
  <div class="b"><b>Vai trò của bot</b>Bot này có nhận loại việc đó không.</div><span class="a">+</span>
  <div class="b"><b>Quyền dùng bot của bạn</b>Bạn được nhờ bot làm tới đâu.</div><span class="a">+</span>
  <div class="b"><b>Quyền tài khoản web</b>Ví dụ sale chỉ thêm logo cho khách mình phụ trách.</div><span class="a">=</span>
  <div class="b ok">Bot làm việc</div>
</div>

<div class="cols">
  <div>
    <h3>Quyền dùng bot của từng người</h3>
    <p class="small lead">Đặt ở ${m("Cài đặt Zalo", "Nhân viên và quyền")}.</p>
    <table class="t">
      <tr><th style="width:27mm">Mức</th><th>Được làm</th></tr>
      <tr><td>Đầy đủ</td><td>Tra cứu, tính giá, tạo catalog và ảnh thiết kế, lên và đăng kịch bản chăm sóc.</td></tr>
      <tr><td>Chỉ tra cứu</td><td>Tìm khách, xem lịch sử, tính giá và lưu báo giá, hỏi kỹ thuật, gửi lại ảnh cũ. Không tạo ảnh mới, không sửa hay đăng kịch bản.</td></tr>
      <tr><td>Không dùng bot</td><td>Bot không nhận lệnh của người này.</td></tr>
    </table>
  </div>
  <div>
    <h3>Vai trò của từng bot</h3>
    <p class="small lead">Đặt ở ${m("Hệ thống", "Kết nối", "Zalo")}.</p>
    <table class="t">
      <tr><th style="width:31mm">Vai trò</th><th>Bot nhận việc gì</th></tr>
      <tr><td>Trợ lý đầy đủ</td><td>Mọi việc.</td></tr>
      <tr><td>Trợ lý bán hàng</td><td>Tra cứu, tạo ảnh, tính giá. Hợp với bot ở nhóm khách.</td></tr>
      <tr><td>Chăm sóc nhóm</td><td>Chỉ lên, sửa, đăng kịch bản chăm sóc.</td></tr>
      <tr><td>Chỉ tra cứu</td><td>Chỉ trả lời tra cứu, không tạo gì mới.</td></tr>
      <tr><td>Chỉ gửi tin</td><td>Không nhận lệnh, chỉ dùng để gửi bài và ảnh.</td></tr>
    </table>
  </div>
</div>

<!-- ============ PHẦN 2 ============ -->
${part(2, "Cài đặt lần đầu", pill("admin"), "Năm bước, làm một lần. Chỉ tài khoản quản trị viên thấy các mục này.")}

<h2><span class="no">Bước 1</span>Tạo tài khoản cho nhân viên</h2>
<div class="cols w46">
  <ol class="steps">
    <li>Vào ${m("Hệ thống", "Người dùng")}.</li>
    <li>Ở khối <b>Thêm tài khoản</b>, nhập <b>Tên</b>, <b>Email đăng nhập</b>, <b>Mật khẩu tạm</b> (từ 8 ký tự) và chọn <b>Vai trò</b>.</li>
    <li>Gửi email và mật khẩu tạm cho nhân viên. Lần đăng nhập đầu, họ phải tự đặt mật khẩu riêng.</li>
  </ol>
  <div>
    <div class="note"><b>Lưu ý.</b> Web không có trang tự đăng ký. Nên có ít nhất <b>hai quản trị viên</b> để người này đặt lại mật khẩu được cho người kia. Nhân viên nghỉ việc: bấm <b>Khóa</b>, bot cũng thôi nhận lệnh của họ.</div>
  </div>
</div>
${fig({ file: "02-nguoi-dung.png", cap: "<b>Hình 1.</b> Trang Người dùng: khối Thêm tài khoản và danh sách tài khoản.", need: "Trang Hệ thống > Người dùng (khối Thêm tài khoản)" })}

<h2><span class="no">Bước 2</span>Tạo bot trên Zalo (làm trên điện thoại)</h2>
<div class="cols w46">
  <ol class="steps">
    <li>Mở Zalo, tìm mini app <b>Zalo Bot Creator</b>.</li>
    <li>Tạo bot mới và đặt tên. Khách sẽ thấy tên này trong nhóm.</li>
    <li>Sao chép <b>token</b> của bot. Token giống như mật khẩu của bot: không gửi cho ai ngoài quản trị viên.</li>
  </ol>
  <div>
    <div class="note"><b>Giới hạn của Zalo (gói miễn phí).</b> Mỗi tài khoản Zalo tạo được 3 bot. Mỗi bot vào tối đa 3 nhóm, nhắn với tối đa 50 người, gửi tối đa 3.000 tin mỗi tháng.</div>
  </div>
</div>
${fig({ file: "z1-zalo-bot-creator.png", cap: "<b>Hình 2.</b> Zalo Bot Creator: tạo bot và sao chép token.", need: "Ảnh chụp điện thoại: màn hình tạo bot và chỗ sao chép token trong Zalo Bot Creator" })}

<h2><span class="no">Bước 3</span>Kết nối bot vào hệ thống và bật Zalo</h2>
<ol class="steps">
  <li>Vào ${m("Hệ thống", "Kết nối", "Zalo")}, bấm <b>Thêm bot</b>.</li>
  <li>Nhập <b>Tên gợi nhớ</b> (ví dụ: Bot nhóm khách sỉ), dán <b>Token của bot</b> rồi lưu. Token đúng thì hệ thống mới lưu và tự đăng ký webhook (đường để bot nhận tin). Nếu dòng Webhook chưa ghi “Đã đăng ký”, bấm <b>Đăng ký webhook</b>.</li>
  <li>Chọn <b>Vai trò</b> cho bot (bảng ở Phần 1).</li>
  <li>Vào ${m("Cài đặt Zalo", "Tổng quan")}, gạt công tắc <b>Bật Zalo</b>. Bật thêm <b>Trợ lý nhận lệnh</b> (mục Trợ lý AI) và <b>Ghép nối nhân viên</b> (mục Nhân viên và quyền).</li>
</ol>
${fig({ file: "03-ket-noi-zalo.png", cap: "<b>Hình 3.</b> Hệ thống › Kết nối › Zalo: nút Thêm bot, vai trò của bot và tình trạng webhook.", need: "Trang Hệ thống > Kết nối > Zalo (có ít nhất một bot đã kết nối)" })}

<h2><span class="no">Bước 4</span>Mời bot vào nhóm khách</h2>
<ol class="steps">
  <li>Trong Zalo Bot Creator, mở trang thông tin bot và lấy <b>link của bot</b>.</li>
  <li>Gửi link đó vào nhóm Zalo. <b>Trưởng nhóm</b> bấm vào link và xác nhận thêm bot.</li>
  <li>Trong nhóm, gõ ${k("@tên bot")} hoặc trả lời một tin của bot. Nhóm sẽ hiện ở ${m("Cài đặt Zalo", "Nhóm và gửi ảnh")}.</li>
  <li>Bấm <b>Gửi tin thử</b>, rồi <b>đặt tên nhóm theo tên khách</b>: bot lấy tên này làm tên khách hàng khi nhận logo mới.</li>
</ol>
<div class="cols">
  ${fig({ file: "z2-moi-bot-vao-nhom.png", cap: "<b>Hình 4.</b> Gửi link bot vào nhóm, trưởng nhóm xác nhận.", need: "Ảnh Zalo: link bot gửi trong nhóm và màn hình xác nhận thêm bot" })}
  ${fig({ file: "04-nhom-gui-anh.png", cap: "<b>Hình 5.</b> Cài đặt Zalo › Nhóm và gửi ảnh.", need: "Trang Cài đặt Zalo > Nhóm và gửi ảnh (bảng Nhóm Zalo)" })}
</div>

<h2><span class="no">Bước 5</span>Cấp quyền dùng bot cho từng nhân viên</h2>
<ol class="steps">
  <li>Vào ${m("Cài đặt Zalo", "Nhân viên và quyền")}.</li>
  <li>Ở cột <b>Quyền dùng bot</b>, chọn mức cho từng người (bảng ở Phần 1).</li>
  <li>Bấm <b>Chép hướng dẫn</b> rồi dán gửi cho người đó. Họ tự ghép nối theo Phần 3, mục 2, không cần bạn duyệt.</li>
</ol>
${fig({ file: "05-nhan-vien-quyen.png", cap: "<b>Hình 6.</b> Cài đặt Zalo › Nhân viên và quyền: cột Quyền dùng bot và nút Chép hướng dẫn.", need: "Trang Cài đặt Zalo > Nhân viên và quyền" })}

<!-- ============ PHẦN 3 ============ -->
${part(3, "Việc hằng ngày của Sale", `${pill("sale")} ${pill("mkt")} ${pill("admin")}`, "Đăng nhập, ghép nối Zalo một lần, rồi dùng bot và web để làm việc với khách.")}

<h2><span class="no">Mục 1</span>Đăng nhập lần đầu</h2>
<div class="cols w46">
  <div>
    <ol class="steps">
      <li>Mở <b>${SITE}</b>, nhập <b>Email</b> và <b>mật khẩu tạm</b> do quản trị viên gửi, bấm <b>Đăng nhập</b>.</li>
      <li>Hệ thống yêu cầu đặt mật khẩu mới ngay. Đặt xong là vào được.</li>
      <li>Quên mật khẩu: báo quản trị viên đặt lại mật khẩu tạm.</li>
    </ol>
    <div class="note"><b>Đổi mật khẩu về sau.</b> Bấm tên mình ở góc phải, chọn <b>Tài khoản của tôi</b>. Ở đó cũng xem được các thiết bị đang đăng nhập.</div>
  </div>
  ${fig({ file: "01-dang-nhap.png", cap: "<b>Hình 7.</b> Trang đăng nhập.", need: "Trang đăng nhập", marks: [[1, 15, 38.7], [2, 15, 55.2], [3, 15, 75.2]] })}
</div>

<h2><span class="no">Mục 2</span>Ghép nối Zalo với tài khoản của bạn</h2>
<p class="lead">Làm một lần cho mỗi bot. Chưa ghép nối thì bot không nhận lệnh của bạn.</p>
<div class="cols w46">
  <div>
    <ol class="steps">
      <li>Trên web, bấm tên mình ở góc phải, chọn <b>Tài khoản của tôi</b>, xem mục <b>Dùng hệ thống qua Zalo</b>.</li>
      <li>Bấm <b>Chép</b> để lấy dòng lệnh có mã 6 số của riêng bạn, ví dụ ${k("/ghepnoi 482913")}.</li>
      <li>Mở Zalo, vào chat <b>riêng</b> với bot của xưởng, dán và gửi.</li>
      <li>Bot báo đã ghép nối là dùng được ngay. Xưởng có nhiều bot thì gửi dòng đó cho từng bot.</li>
    </ol>
    <div class="note red"><b>Giữ kín mã.</b> Ai có mã là ra lệnh được cho bot dưới tên bạn. Không gửi mã vào nhóm. Nghi lộ thì bấm <b>Đổi mã</b>. Nhập sai 5 lần, bot im với bạn 1 giờ.</div>
  </div>
  ${chat({ title: "Bot Trường Minh", sub: "Chat riêng với bot", cap: "<b>Hình 8.</b> Minh họa: gửi lệnh ghép nối trong chat riêng với bot.", msgs: [["me", "Bạn", "/ghepnoi 482913"], ["bot", "Bot Trường Minh", "Đã ghép nối Zalo này với tài khoản Nguyễn Thu Lan (Sale)."]] })}
</div>
${fig({ file: "06-tai-khoan-zalo.png", cap: "<b>Hình 9.</b> Tài khoản của tôi › Dùng hệ thống qua Zalo: dòng lệnh ghép nối và nút Chép.", need: "Trang Tài khoản của tôi, mục Dùng hệ thống qua Zalo" })}

<h2><span class="no">Mục 3</span>Ra lệnh cho bot trong nhóm khách</h2>
<p><b>Tag bot rồi nói việc cần làm bằng lời thường</b>, không cần nhớ cú pháp. Bot hỏi lại khi thiếu thông tin và gửi kết quả vào đúng nhóm đó. Khách trong nhóm tag bot thì bot không làm.</p>
<table class="t plain">
  <tr><th style="width:52mm">Bạn muốn</th><th>Nhắn trong nhóm</th></tr>
  <tr><td>Làm catalog cho <b>logo mới</b></td><td>Gửi ảnh logo vào nhóm kèm ${k("@Bot làm catalog cho logo này")}</td></tr>
  <tr><td>Làm catalog cho khách đã có</td><td>${k("@Bot làm catalog cho Cà phê Gió")}</td></tr>
  <tr><td>Thiết kế theo chất liệu khách chọn</td><td>${k("@Bot ảnh 2 số 3 và 5 làm móc khóa")} <span class="lead">(số in trên ảnh catalog)</span></td></tr>
  <tr><td>Tạo ảnh theo mẫu khách từng ưng</td><td>${k("@Bot tạo ảnh cho khách Cà phê Gió theo mẫu khách từng ưng")}</td></tr>
  <tr><td>Tính giá</td><td>${k("@Bot tính giá hình 1 số 3, logo rộng 5 cm, 1000 cái")}</td></tr>
  <tr><td>Lưu báo giá vừa tính</td><td>${k("lưu báo giá")}</td></tr>
  <tr><td>Gửi lại mẫu cũ (không tốn lượt)</td><td>${k("@Bot gửi lại mẫu thiết kế lần trước của Cà phê Gió")}</td></tr>
  <tr><td>Hỏi kỹ thuật</td><td>${k("@Bot mẫu dày 0.3 mm khắc được không?")}</td></tr>
  <tr><td>Hỏi tiến độ, hạn mức</td><td>${k("@Bot xong chưa?")} &nbsp; ${k("@Bot còn bao nhiêu lượt?")}</td></tr>
  <tr><td>Đồng ý hoặc hủy đề xuất của bot</td><td>${k("ok")} &nbsp; ${k("thôi")} <span class="lead">(đề xuất quá 30 phút tự hết hiệu lực)</span></td></tr>
</table>
<div class="cols w64" style="margin-top:2mm">
  ${chat({ title: "Nhóm Cà phê Gió", sub: "Nhóm khách · có bot của xưởng", cap: "<b>Hình 10.</b> Minh họa: tag bot giao việc trong nhóm khách. Câu chữ thật của bot có thể khác.", msgs: [["me", "Lan (sale)", `<span class="tagb">@Bot Trường Minh</span> tạo ảnh cho khách Cà phê Gió theo mẫu khách từng ưng`], ["bot", "Bot Trường Minh", "Em đề xuất làm 2 ảnh thiết kế cho Cà phê Gió bằng chất liệu khách đã chốt lần trước. Tốn khoảng 2 lượt tạo ảnh. Anh/chị nhắn “ok” để em làm, hoặc nói cần đổi gì ạ."], ["me", "Lan (sale)", "ok"], ["bot", "Bot Trường Minh", `Em gửi 2 ảnh thiết kế ạ.<br><span class="img"><span>ảnh 1</span><span>ảnh 2</span></span>`]] })}
  <div>
    <div class="note"><b>Đọc kỹ trước khi nhắn “ok”.</b> Xem lại tên khách, thương hiệu, chất liệu, số ảnh và số lượt trong câu đề xuất của bot. AI đôi khi hiểu chưa đúng.</div>
    <div class="note"><b>Bot chỉ thấy tin có tag.</b> Zalo chỉ gửi cho bot những tin có @bot hoặc tin trả lời bot. Logo phải gửi <b>kèm tag</b>.</div>
    <div class="note"><b>Trong nhóm bot nói ít.</b> Bot chỉ gửi số lượng, đơn giá, thành tiền. Chi tiết nội bộ thì nhắn riêng cho bot.</div>
  </div>
</div>

<h2><span class="no">Mục 4</span>Nhắn riêng cho bot</h2>
<p>Dùng chat riêng cho <b>những việc khách không nên thấy</b>: bản nháp bài chăm sóc, giá chi tiết, tra khách theo tên gần đúng. Nhắn riêng thì không cần tag.</p>
<div class="cols w64">
  <table class="t plain">
    <tr><th style="width:39mm">Bạn muốn</th><th>Nhắn riêng cho bot</th></tr>
    <tr><td>Lên kịch bản chăm sóc</td><td>${k("lên kịch bản nhóm Cà phê Gió 2 ngày, chủ đề Giáng sinh")}</td></tr>
    <tr><td>Sửa một bài</td><td>${k("sửa B2 ngắn gọn hơn")}</td></tr>
    <tr><td>Dời lịch, bỏ bài</td><td>${k("đổi B3 sang 8 giờ tối")} &nbsp; ${k("bỏ B4")}</td></tr>
    <tr><td>Đăng bài</td><td>${k("đăng B1 ngay")}, bot nhắc lại nội dung, nhắn ${k("ok")} thì bot mới đăng</td></tr>
    <tr><td>Xem giá chi tiết</td><td>Hỏi giá như ở nhóm, bot trả thêm khổ cuộn, tiền vật liệu, phí từng công đoạn</td></tr>
    <tr><td>Lệnh gõ nhanh</td><td>${k("/help")} danh sách lệnh · ${k("/status")} tình trạng hệ thống · ${k("/today")} lượt tạo ảnh hôm nay · ${k("/reset")} cho bot quên chuyện cũ</td></tr>
  </table>
  ${chat({ title: "Bot Trường Minh", sub: "Chat riêng với bot", cap: "<b>Hình 11.</b> Minh họa: lên và đăng bài chăm sóc qua chat riêng.", msgs: [["me", "Bạn", "lên kịch bản nhóm Cà phê Gió 2 ngày, chủ đề Giáng sinh"], ["bot", "Bot Trường Minh", "B1 · 9:00 hôm nay · Chào buổi sáng cả nhà…<br>B2 · 20:00 hôm nay · Mẫu tem mới…<br>B3 · 9:00 ngày mai · …"], ["me", "Bạn", "đăng B1 ngay"], ["bot", "Bot Trường Minh", "(nhắc lại nội dung B1 và tên nhóm) Anh/chị nhắn “ok” để em đăng, hoặc “thôi” để bỏ."]] })}
</div>

<h2><span class="no">Mục 5</span>Thao tác trên web</h2>
<h3>Tạo ảnh mẫu cho một logo</h3>
<ol class="steps">
  <li>Vào <b>Trang chính</b> (hoặc <b>Khách hàng</b>), mở thư mục khách hàng, <b>bấm vào logo</b> cần làm.</li>
  <li><b>Chọn trang mẫu</b>: các trang mặc định đã tick sẵn, tick thêm hoặc bỏ bớt nếu cần.</li>
  <li><b>Xác nhận</b>: xem Chi phí ước tính và Lượt hôm nay, rồi bấm <b>Bắt đầu tạo ảnh</b>. Để trang mở, trang tự cập nhật khi xong.</li>
  <li>Ở trang kết quả, <b>bấm số dưới ảnh</b> để chọn chất liệu khách ưng, rồi sang <b>Bước 2: Thiết kế</b> để làm ảnh sản phẩm theo chất liệu đó.</li>
  <li>Gửi khách: bấm <b>Copy</b> dưới ảnh rồi dán (Ctrl+V) vào Zalo, hoặc tải cả bộ dạng ZIP hay PDF.</li>
</ol>
<div class="cols">
  ${fig({ file: "07-trang-chinh.png", cap: "<b>Hình 12.</b> Trang chính: mở thư mục khách hàng và bấm vào logo.", need: "Trang chính (thư mục khách hàng, logo)" })}
  ${fig({ file: "08-ket-qua.png", cap: "<b>Hình 13.</b> Trang kết quả: ảnh catalog có số, nút Copy và tải về.", need: "Trang kết quả một phiên (ảnh catalog có số, nút Copy)" })}
</div>

<h3>Báo giá sản xuất</h3>
<ol class="steps">
  <li>Vào ${m("Báo giá", "Báo giá sản xuất")}. Chọn <b>logo</b>, <b>chất liệu</b>, nhập <b>chiều rộng logo (cm)</b>; chiều cao hệ thống tự tính.</li>
  <li>Bấm <b>Tính giá</b> để xem giá theo từng mốc số lượng. Muốn giữ lại thì bấm <b>Lưu báo giá</b>.</li>
  <li>Mẫu cần đo thời gian máy sẽ vào <b>Hàng chờ đo</b> để thợ đo; đo xong giá tự tính lại.</li>
</ol>
${fig({ file: "09-bao-gia.png", cap: "<b>Hình 14.</b> Báo giá sản xuất: chọn logo, chất liệu, kích thước rồi bấm Tính giá.", need: "Trang Báo giá sản xuất (đã có bảng giá theo mốc số lượng)" })}

<h3>Các mục khác trong menu</h3>
<table class="t">
  <tr><th style="width:38mm">Mục</th><th>Dùng để</th></tr>
  <tr><td>Lịch sử</td><td>Mở lại mọi phiên đã tạo, xếp theo Khách hàng › Thương hiệu › Logo. Lọc “Của tôi” để xem phiên của mình.</td></tr>
  <tr><td>Hộp thư Zalo</td><td>Xem tin khách nhắn bot và trả lời ngay trên web; gửi ảnh mẫu của một phiên cho khách. Bot không tự trả lời ở đây.</td></tr>
  <tr><td>Kịch bản chăm sóc</td><td>Xem các bài AI đã lên cho từng nhóm, sửa chữ, đổi ảnh rồi bấm <b>Đăng ngay</b>.</td></tr>
  <tr><td>Mẫu Pinterest</td><td>Xem mẫu tham khảo, copy gửi khách, hoặc bấm <b>Thiết kế theo mẫu</b> để AI làm logo của khách theo mẫu đó.</td></tr>
  <tr><td>Kiến thức xưởng</td><td>Tra thông tin để tư vấn. Mục <b>Công khai</b> nói thẳng với khách được; mục <b>Nội bộ</b> chỉ để bạn hiểu, không gửi nguyên văn cho khách.</td></tr>
  <tr><td>Lead</td><td>Danh sách khách để lại số điện thoại trên Facebook; lọc “Gán cho tôi” để xem lead của mình.</td></tr>
  <tr><td>Hướng dẫn Zalo</td><td>Bản hướng dẫn đầy đủ ngay trong hệ thống, có thêm nhiều câu lệnh mẫu.</td></tr>
</table>

<!-- ============ PHẦN 4 ============ -->
${part(4, "Lưu ý khi sử dụng", `${pill("admin")} ${pill("mkt")} ${pill("sale")}`, "Những điều hay nhầm nhất. Đọc một lần trước khi dùng với khách thật.")}

<div class="tight"><div class="cols">
  <div class="card">
    <h3>Khi làm việc trong nhóm có khách</h3>
    <ul class="dots">
      <li><b>Tin đã gửi không thu hồi được.</b> Đọc lại trước khi nhắn “ok”.</li>
      <li>Việc nội bộ (bản nháp bài chăm sóc, giá chi tiết) thì <b>nhắn riêng</b> cho bot.</li>
      <li>Trong nhóm, gõ <b>đúng tên khách hoặc thương hiệu</b>. Bot không tra tên gần đúng ở nhóm và không nhắc tới khách khác.</li>
      <li>Bot không tự trả lời khách. Khách hỏi gì, bạn là người trả lời.</li>
    </ul>
  </div>
  <div class="card">
    <h3>Khi ra lệnh cho bot</h3>
    <ul class="dots">
      <li>Bot trả lời sau <b>5 đến 20 giây</b>. Đừng gửi lặp lại cùng một lệnh.</li>
      <li>Bot <b>chỉ đọc chữ</b>. Tin thoại, file, sticker bot không đọc.</li>
      <li>Bot nhớ mạch chuyện khoảng 2 giờ. Thấy bot lẫn sang chuyện cũ thì nhắn riêng ${k("/reset")}.</li>
      <li>Bot chưa có thông tin thì nói thẳng là chưa có. <b>Đừng tự đoán</b> giá hay thời gian thay bot.</li>
    </ul>
  </div>
  <div class="card">
    <h3>Hạn mức và chi phí</h3>
    <ul class="dots">
      <li><b>Mỗi ảnh tạo tốn một lượt</b>, tính vào hạn mức ngày của bạn, dù tạo trên web hay qua bot.</li>
      <li>Việc tốn từ 12 lượt trở lên, bot luôn hỏi xác nhận trước.</li>
      <li>Tính giá, lưu báo giá, gửi lại ảnh cũ <b>không tốn lượt</b>.</li>
      <li>Mỗi bot gửi tối đa <b>3.000 tin mỗi tháng</b> (ảnh cũng tính 1 tin). Hết thì bot ngừng gửi.</li>
    </ul>
  </div>
  <div class="card">
    <h3>Tài khoản và bảo mật</h3>
    <ul class="dots">
      <li>Mỗi người một tài khoản. <b>Không dùng chung</b>, không cho mượn mã ghép nối.</li>
      <li>Việc bot làm được ghi dưới tên bạn. Lộ mã thì bấm <b>Đổi mã</b> ngay.</li>
      <li>Sale xem được dữ liệu của người khác nhưng <b>chỉ sửa và thêm</b> cho khách mình phụ trách.</li>
    </ul>
  </div>
</div></div>

<!-- ============ PHẦN 5 ============ -->
<h2 style="margin-top:5mm"><span class="no">Phần 5</span>Sự cố thường gặp</h2>
<table class="t sm">
  <tr><th style="width:50mm">Hiện tượng</th><th>Cách xử lý</th><th style="width:30mm">Ai xử lý</th></tr>
  <tr><td>Tag bot nhưng bot im lặng</td><td>Kiểm tra bạn đã ghép nối <b>với đúng bot đó</b> chưa (Mục 2). Vẫn im thì báo quản trị viên xem công tắc Bật Zalo, Trợ lý nhận lệnh và quyền dùng bot của bạn.</td><td>Sale, quản trị viên</td></tr>
  <tr><td>Bot nói việc này ngoài vai trò của nó</td><td>Dùng bot khác của xưởng, hoặc nhờ quản trị viên đổi vai trò bot.</td><td>Quản trị viên</td></tr>
  <tr><td>Bot báo mã ghép nối chưa đúng</td><td>Xem lại mã ở Tài khoản của tôi. Sai 5 lần phải chờ 1 giờ.</td><td>Sale</td></tr>
  <tr><td>Bot trả lời “chưa có thông tin”</td><td>Kho kiến thức chưa có bài đó. Câu hỏi đã được ghi lại để quản trị viên bổ sung.</td><td>Quản trị viên</td></tr>
  <tr><td>Gửi ảnh báo lỗi 429 hoặc 401</td><td><b>429</b>: bot hết hạn mức tin tháng của Zalo, kết nối thêm bot khác hoặc chờ Zalo làm mới. <b>401</b>: token của bot sai hoặc đã đổi, vào Kết nối › Zalo bấm Kiểm tra token rồi Đổi token.</td><td>Quản trị viên</td></tr>
  <tr><td>Nhóm không hiện trong danh sách</td><td>Nhờ một người trong nhóm gõ @tên bot hoặc trả lời tin của bot.</td><td>Quản trị viên</td></tr>
  <tr><td>Không copy được ảnh để dán Zalo</td><td>Trình duyệt chỉ copy một ảnh mỗi lần. Không được thì dùng nút tải ZIP.</td><td>Sale</td></tr>
  <tr><td>Hết lượt tạo ảnh trong ngày</td><td>Chờ sang ngày mới, hoặc báo quản trị viên tăng hạn mức.</td><td>Quản trị viên</td></tr>
</table>

</body>
</html>`;

fs.writeFileSync(OUT_HTML, html, "utf8");

const EDGE = ["C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe", "C:/Program Files/Microsoft/Edge/Application/msedge.exe", "C:/Program Files/Google/Chrome/Application/chrome.exe"].find((p) => fs.existsSync(p));
if (!EDGE) {
  console.error("Không tìm thấy Microsoft Edge hoặc Chrome để in PDF. File HTML đã ghi: " + OUT_HTML);
  process.exit(1);
}
const profile = fs.mkdtempSync(path.join(os.tmpdir(), "huong-dan-pdf-"));
const r = spawnSync(EDGE, ["--headless=new", "--disable-gpu", "--no-pdf-header-footer", `--user-data-dir=${profile}`, `--print-to-pdf=${OUT_PDF}`, pathToFileURL(OUT_HTML).href], { stdio: "ignore", timeout: 120000 });
fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5 });
if (r.status !== 0 || !fs.existsSync(OUT_PDF)) {
  console.error("In PDF không thành công (mã " + r.status + ").");
  process.exit(1);
}
console.log("Đã ghi: " + OUT_PDF);
if (missing.length) {
  console.log(`\nCòn thiếu ${missing.length} ảnh (đặt vào thư mục anh/ rồi chạy lại):`);
  for (const x of missing) console.log("  - " + x);
}
