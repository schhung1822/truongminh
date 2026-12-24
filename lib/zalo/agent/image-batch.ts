/**
 * Ảnh nào của cuộc chat còn DÙNG ĐƯỢC khi có ảnh tải hỏng (docs/DECISIONS.md D158, nới ở D208). Phép tính thuần, có test.
 *
 * D158: ảnh mới nhất tải hỏng thì KHÔNG lùi về ảnh cũ hơn, để lệnh "làm catalog cho logo này" không lặng lẽ dùng tấm logo của hôm
 * trước. Nhưng người trong nhóm hay gửi CẢ LOẠT ảnh một lúc: một ảnh trong loạt hỏng mà bỏ luôn các ảnh còn lại thì cả lệnh đổ, dù
 * hai trong ba ảnh đã tải được (đã xảy ra ngày 24/12/2026). Nên từ D208:
 * - ảnh tải được gửi CÙNG ĐỢT với ảnh hỏng (cách nhau không quá SAME_BATCH_MS) vẫn dùng được, và nơi gọi nói rõ có ảnh hỏng;
 * - ảnh cũ hơn đợt đó vẫn bị chặn như D158;
 * - ảnh người ra lệnh chỉ đích danh (reply) mà hỏng thì không dùng ảnh nào: họ đang nói đúng ảnh đó.
 */

/** Hai ảnh gửi cách nhau không quá ngần này là cùng một đợt gửi (một album, hoặc bấm gửi liền mấy ảnh). */
export const SAME_BATCH_MS = 60_000;

export type BatchImage = { id: string; mediaPath: string | null; createdAt: Date };

export type UsableImages<T> = {
  /** các ảnh dùng được, giữ thứ tự đưa vào (ảnh được reply trước, rồi mới nhất trước) */
  images: T[];
  /** giờ gửi của ảnh hỏng MỚI NHẤT; null = không ảnh nào hỏng trong phần đã xét */
  lostAt: Date | null;
  /** các ảnh hỏng đã gặp trước khi dừng (mới nhất trước): cùng đợt với ảnh dùng được, hoặc chính là ảnh chắn đường */
  lost: T[];
};

/**
 * `rows` xếp mới nhất trước; `pinnedId` = ảnh được reply (nếu có thì nó đứng đầu `rows`).
 */
export function pickUsableImages<T extends BatchImage>(rows: readonly T[], pinnedId: string | null | undefined): UsableImages<T> {
  const pinned = pinnedId ? rows.find((r) => r.id === pinnedId) : undefined;
  if (pinned && !pinned.mediaPath) return { images: [], lostAt: pinned.createdAt, lost: [pinned] };
  const images: T[] = [];
  const lost: T[] = [];
  /** giờ gửi của ảnh hỏng mới nhất (không tính ảnh được reply, vốn đứng ngoài thứ tự thời gian) */
  let blockAt: number | null = null;
  for (const row of rows) {
    if (pinned && row.id === pinned.id) {
      images.push(row);
      continue;
    }
    const at = row.createdAt.getTime();
    // đã ra khỏi đợt của ảnh hỏng: mọi ảnh từ đây về trước đều bị chặn (D158)
    if (blockAt !== null && blockAt - at > SAME_BATCH_MS) break;
    if (row.mediaPath) images.push(row);
    else {
      lost.push(row);
      blockAt ??= at;
    }
  }
  return { images, lostAt: lost[0]?.createdAt ?? null, lost };
}

/**
 * Trong các ảnh hỏng, những ảnh gửi CÙNG ĐỢT với ít nhất một ảnh đang dùng (cách không quá SAME_BATCH_MS). Ảnh hỏng từ một đợt khác
 * (cũ hơn hẳn ảnh đang dùng) không liên quan tới lệnh này: không nhắc tới nó.
 */
export function lostBesideImages<T extends { createdAt: Date }>(images: readonly { createdAt: Date }[], lost: readonly T[]): T[] {
  return lost.filter((l) => images.some((m) => Math.abs(m.createdAt.getTime() - l.createdAt.getTime()) <= SAME_BATCH_MS));
}

/** Người ra lệnh đã được nói về ảnh tải hỏng trong chính câu trả lời này chưa (để không nói hai lần). */
export const mentionsLostImage = (text: string): boolean => /không tải được|tải hỏng|tải lỗi|chưa tải được/i.test(text);

/** Câu nói thêm với người ra lệnh khi có ảnh cùng đợt tải hỏng mà việc vẫn làm bằng các ảnh còn lại. `when` = giờ gửi đã viết sẵn ("11:31"). */
export function lostInBatchNote(count: number, when: string): string {
  const which = count === 1 ? "1 ảnh" : `${count} ảnh`;
  return `Lưu ý: có ${which} anh/chị gửi lúc ${when} em không tải được nên em chưa dùng ảnh đó. Cần làm cả ảnh đó thì anh/chị gửi lại rồi tag em giúp ạ.`;
}
