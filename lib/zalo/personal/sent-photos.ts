/**
 * NHÃN của các ảnh kết quả trợ lý vừa gửi vào nhóm qua tài khoản Zalo cá nhân (docs/DECISIONS.md D208): "ảnh catalog chất liệu của
 * logo X". Người trong nhóm hay bấm trả lời (reply) vào MỘT ảnh trong album rồi nhắn "cách điệu số 50 đi"; vừa có catalog của hai
 * logo thì phải biết ảnh đó thuộc catalog nào, không thì trợ lý lại hỏi "của logo nào ạ?".
 *
 * Ảnh trợ lý gửi được Zalo dội lại (selfListen) và bộ nghe lưu thành một dòng tin ảnh (ingest.ts). Nhãn được ghi vào ô chữ của
 * chính dòng đó, theo hai đường để không lệ thuộc việc dòng tin hay kết quả gửi tới trước:
 * - gửi xong, nơi gửi ghi nhớ nhãn theo mã tin ở đây và sửa các dòng ĐÃ có (tasks.ts);
 * - dòng tin tạo SAU đó thì bộ nghe lấy nhãn ở đây lúc tạo.
 * Chỉ nằm trong bộ nhớ của tiến trình. Phép tính thuần, có test.
 */

const MAX_ENTRIES = 600;
/** Tin dội lại tới trong vài giây; giữ nhãn lâu hơn thế nhiều cho chắc. */
const TTL_MS = 10 * 60_000;

const g = globalThis as unknown as { __zaloSentPhotos?: Map<string, { caption: string; at: number }> };
const memory = () => (g.__zaloSentPhotos ??= new Map());

/** Nhãn của một ảnh kết quả. `what` = loại kết quả viết thường ("catalog chất liệu", "ảnh cách điệu logo"). */
export function resultCaption(what: string, brandName: string): string {
  const kind = /^ảnh /i.test(what) ? what : `ảnh ${what}`;
  return `${kind} của logo "${brandName.replace(/["\s]+/g, " ").trim().slice(0, 140)}"`;
}

/**
 * Loại kết quả kèm các số mẫu in trên ĐÚNG ảnh đó (D220): "ảnh cách điệu logo (mẫu số 5 đến 8)", để ai trả lời vào ảnh rồi chỉ nói
 * "tiếp tục đi" thì trợ lý biết là các mẫu nào. Số trên một ảnh luôn liền nhau.
 */
export function numberedKind(what: string, numbers: readonly number[]): string {
  if (numbers.length === 0) return what;
  const from = Math.min(...numbers);
  const to = Math.max(...numbers);
  return `${what} (mẫu số ${from === to ? from : `${from} đến ${to}`})`;
}

const NUMBERS = / \(mẫu số (\d{1,4})(?: đến (\d{1,4}))?\)(?= của logo ")/;

/** Các số mẫu ghi trong nhãn của một ảnh; nhãn không có số (ảnh cũ, catalog, ảnh thiết kế) thì rỗng. */
export function numbersOfCaption(caption: string | null | undefined): number[] {
  const m = brandOfCaption(caption) ? NUMBERS.exec(caption ?? "") : null;
  if (!m) return [];
  const from = Number(m[1]);
  const to = Number(m[2] ?? m[1]);
  return to >= from && to - from < 100 ? Array.from({ length: to - from + 1 }, (_, i) => from + i) : [];
}

/** Nhãn bỏ phần số mẫu: các ảnh của một album lại cùng một nhãn, để gộp thành một dòng. */
export function captionWithoutNumbers(caption: string): string {
  return caption.replace(NUMBERS, "");
}

/** Tên logo ghi trong một nhãn do resultCaption viết; null khi chữ đó không phải nhãn. */
export function brandOfCaption(caption: string | null | undefined): string | null {
  const m = /^ảnh .{1,80} của logo "([^"]{1,140})"$/i.exec((caption ?? "").trim());
  return m ? m[1].trim() || null : null;
}

/** Ghi nhớ nhãn cho các ảnh vừa gửi. `zaloMessageIds` = mã tin như lưu ở cột zaloMessageId. */
export function noteSentPhotos(zaloMessageIds: readonly string[], caption: string, now = Date.now()): void {
  const map = memory();
  for (const id of zaloMessageIds) {
    map.delete(id);
    map.set(id, { caption, at: now });
  }
  for (const key of map.keys()) {
    if (map.size <= MAX_ENTRIES) break;
    map.delete(key);
  }
}

/** Nhãn của một ảnh trợ lý vừa gửi, lấy xong thì quên; null = không phải ảnh trợ lý gửi (chủ tài khoản tự gửi) hoặc đã quá lâu. */
export function takeSentCaption(zaloMessageId: string, now = Date.now()): string | null {
  const map = memory();
  const hit = map.get(zaloMessageId);
  if (!hit) return null;
  map.delete(zaloMessageId);
  return now - hit.at <= TTL_MS ? hit.caption : null;
}

/** Chỉ dùng trong test. */
export function resetSentPhotos(): void {
  g.__zaloSentPhotos = undefined;
}
