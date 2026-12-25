/**
 * Phép tính thuần của lệnh "catalog từ ảnh chụp" (docs/DECISIONS.md D202): một lệnh làm catalog cho NHIỀU logo nằm trong các ảnh
 * chụp gửi vào nhóm, mỗi logo một catalog, một album. Không đụng CSDL, có test.
 */
import { fold } from "../text";

/** Số logo tối đa trong một lệnh: mỗi logo là một lượt vẽ lại và cả một catalog, quá nhiều thì nhóm ngập ảnh và hết hạn mức. */
export const PHOTO_LOGOS_MAX = 8;

const NAME_MAX = 140;

/**
 * Tên các logo trong một lệnh không được trùng nhau: mỗi tên thành một thương hiệu và một album gửi vào nhóm, trùng tên thì hai logo
 * khác nhau nhập chung một thương hiệu. Tên trùng (không kể hoa thường, dấu) được thêm số thứ tự; tên trống thành "Logo".
 */
export function distinctNames(names: readonly string[]): string[] {
  const taken = new Set<string>();
  const key = (s: string) => fold(s).toLowerCase();
  return names.map((raw) => {
    const base = raw.replace(/\s+/g, " ").trim().slice(0, NAME_MAX) || "Logo";
    let name = base;
    for (let n = 2; taken.has(key(name)); n++) name = `${base} (${n})`;
    taken.add(key(name));
    return name;
  });
}

/** Các catalog làm cách catalog gần nhất không quá ngần này thì coi là CÙNG ĐỢT với nó. */
export const CATALOG_BATCH_MS = 20 * 60_000;

/**
 * Trong các catalog gần đây (MỚI NHẤT TRƯỚC, mỗi logo một dòng), lấy những catalog cùng đợt với catalog gần nhất, kể cả nó. Một
 * lệnh "catalog từ ảnh chụp" lên mỗi logo một catalog, mỗi catalog đánh số mẫu riêng: kết quả có từ hai phần tử thì "số 3" không
 * biết là của logo nào và phải hỏi lại.
 */
export function catalogBatch<T extends { task: { createdAt: Date } }>(recent: readonly T[]): T[] {
  if (recent.length === 0) return [];
  const newest = recent[0].task.createdAt.getTime();
  return recent.filter((c) => newest - c.task.createdAt.getTime() <= CATALOG_BATCH_MS);
}

/* ---------- Lưu logo vào thư mục khách, không tạo catalog (D209) ---------- */

const quoted = (names: readonly string[]) => names.map((n) => `"${n}"`).join(", ");
const REDRAW = "bỏ nền và các vật thừa";

/** Nơi lưu, viết cho người đọc: nhóm có thư mục khách thì "vào thư mục khách X", còn lại "cho khách X". */
export function saveTarget(customerName: string, folder: boolean): string {
  return folder ? `vào thư mục khách "${customerName}"` : `cho khách "${customerName}"`;
}

/** Phần chung của câu tả việc và lời nhận việc: lưu những logo nào, vào đâu, bao nhiêu logo phải vẽ lại. `doing` = đang làm (true) hay sẽ làm. */
function saveWhat(names: readonly string[], redraws: number, into: string, doing: boolean): string {
  const n = names.length;
  const will = doing ? "Em đang" : "Em sẽ";
  if (n === 1) return redraws ? `${will} vẽ lại sạch logo ${quoted(names)} từ ảnh chụp (${REDRAW}) rồi lưu ${into}` : `${will} lưu logo ${quoted(names)} ${into}`;
  const each = `mỗi logo một thương hiệu riêng: ${quoted(names)}`;
  if (redraws === n) return `${will} vẽ lại sạch ${n} logo từ ảnh chụp (${REDRAW}) rồi lưu ${into}, ${each}`;
  if (redraws === 0) return `${will} lưu ${n} logo ${into}, ${each}`;
  return `${will} lưu ${n} logo ${into}, ${each}; trong đó ${redraws} logo nằm trong ảnh chụp được vẽ lại sạch (${REDRAW})`;
}

/** Câu tả việc "lưu logo" sắp làm (đứng trong câu hỏi xác nhận). `redraws` = số logo nằm trong ảnh chụp phải vẽ lại sạch, mỗi logo một lượt. */
export function saveLogosSummary(names: readonly string[], redraws: number, into: string): string {
  return `${saveWhat(names, redraws, into, false)}. Em không tạo catalog.`;
}

/** Lời nhận việc khi có logo phải vẽ lại (việc chạy nền, xong mới báo danh sách đã lưu). */
export function saveLogosStarted(names: readonly string[], redraws: number, into: string): string {
  const show = redraws === 1 ? "ảnh logo vừa vẽ lại" : redraws === names.length ? "ảnh từng logo" : "ảnh các logo vừa vẽ lại";
  return `Dạ em nhận rồi ạ. ${saveWhat(names, redraws, into, true)}. Khoảng ${redraws === 1 ? "một hai phút" : "vài phút"}, xong em báo lại kèm ${show} để anh/chị kiểm.`;
}

/** Gợi ý bước kế sau khi đã lưu: muốn xem logo trên chất liệu thì nhắn gì. */
export function catalogHint(names: readonly string[]): string {
  return names.length === 1 ? `Khi cần xem logo này trên các chất liệu, anh/chị nhắn "làm catalog logo ${names[0]}".` : 'Khi cần xem các logo này trên các chất liệu, anh/chị nhắn "làm catalog cho các logo vừa lưu".';
}

/**
 * Các logo KHÔNG lưu lại ở lệnh này: đã lưu từ đúng tấm ảnh đó ở lệnh trước (`saved`), hoặc một lệnh khác đang lưu dở (`busy`).
 * Chuỗi rỗng khi không có logo nào như vậy.
 */
export function skippedLogosText(saved: readonly string[], busy: readonly string[], into: string): string {
  const out: string[] = [];
  if (saved.length === 1) out.push(`Logo ${quoted(saved)} em đã lưu ${into} rồi ạ.`);
  else if (saved.length > 1) out.push(`${saved.length} logo này em đã lưu ${into} rồi ạ: ${quoted(saved)}.`);
  if (busy.length === 1) out.push(`Logo ${quoted(busy)} em đang lưu dở, xong em báo ngay ạ.`);
  else if (busy.length > 1) out.push(`${busy.length} logo này em đang lưu dở, xong em báo ngay ạ: ${quoted(busy)}.`);
  return out.join(" ");
}

/**
 * Lời báo kết quả của việc "lưu logo": danh sách đã lưu (đánh số, đúng thứ tự các ảnh gửi kèm), logo nào chưa lưu được thì nêu riêng
 * kèm lý do, rồi gợi ý bước kế. `redrawn` = logo được vẽ lại từ ảnh chụp (ảnh của nó được gửi kèm để kiểm); `why` = lý do viết cho
 * người đọc, không có dấu chấm cuối. `background` = việc đã chạy nền (mở đầu bằng "Xong rồi ạ").
 */
export function savedLogosText(input: { saved: readonly { name: string; redrawn: boolean }[]; failed: readonly { name: string; why: string }[]; into: string; background: boolean }): string {
  const { saved, failed, into } = input;
  const failedLines = failed.map((f) => `• "${f.name}": ${f.why}.`);
  if (saved.length === 0) {
    return failed.length === 1 ? `Dạ rất tiếc, logo "${failed[0].name}" em chưa lưu được ạ: ${failed[0].why}.` : `Dạ rất tiếc, em chưa lưu được logo nào ạ:\n${failedLines.join("\n")}`;
  }
  const names = saved.map((s) => s.name);
  const redrawn = saved.filter((s) => s.redrawn).length;
  const mixed = redrawn > 0 && redrawn < saved.length;
  const head = input.background ? "Xong rồi ạ. Em" : "Dạ, em";
  const lines: string[] = [];
  if (saved.length === 1) lines.push(`${head} đã lưu logo ${quoted(names)} ${into}${redrawn ? "" : ", lưu nguyên ảnh anh/chị gửi"}.`);
  else lines.push(`${head} đã lưu ${saved.length} logo ${into}, mỗi logo một thương hiệu riêng:`, ...saved.map((s, i) => `${i + 1}. ${s.name}${mixed && s.redrawn ? " (vẽ lại từ ảnh chụp)" : ""}`));
  if (redrawn === 1) lines.push(`Em gửi kèm ảnh logo em vừa vẽ lại${mixed ? ` ("${saved.find((s) => s.redrawn)!.name}")` : ""} để anh/chị kiểm.`);
  else if (redrawn > 1) lines.push(`Em gửi kèm ảnh ${redrawn} logo em vừa vẽ lại, theo đúng thứ tự trên, để anh/chị kiểm.`);
  if (failed.length > 0) lines.push(`Riêng ${failed.length === 1 ? "logo này" : `${failed.length} logo này`} em chưa lưu được:`, ...failedLines);
  lines.push(catalogHint(names));
  return lines.join("\n");
}
