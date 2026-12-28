/**
 * Hai bộ giới hạn nhỏ giữ cho trợ lý trên tài khoản Zalo cá nhân không làm loạn nhóm (D166). Phần thuần, có test; trạng thái
 * giữ trong bộ nhớ của tiến trình (máy chủ khởi động lại thì tính lại từ đầu, chấp nhận được vì chỉ là chốt an toàn).
 */

/** Cửa sổ trượt: mỗi khóa được tối đa `max` lần trong `windowMs`. */
export class SlidingLimiter {
  private readonly hits = new Map<string, number[]>();
  /** lần chặn đầu tiên của mỗi khóa, để chỉ báo một câu */
  private readonly blocked = new Map<string, number>();

  constructor(
    private readonly max: number,
    private readonly windowMs: number,
  ) {}

  /** Ghi một lần dùng. Trả về `allowed` = còn trong hạn mức; `first` = đây là lần đầu bị chặn trong cửa sổ này (để báo một câu rồi im). `max` = trần riêng của lần này. */
  hit(key: string, now: number, max = this.max): { allowed: boolean; first: boolean } {
    const recent = (this.hits.get(key) ?? []).filter((t) => now - t < this.windowMs);
    if (recent.length >= max) {
      this.hits.set(key, recent);
      // chỉ lần chặn ĐẦU TIÊN được `first`: các lần sau trong lúc còn bị chặn thì im, khỏi nói thêm vào nhóm đang ồn
      const blockedBefore = this.blocked.get(key);
      if (blockedBefore !== undefined && now - blockedBefore < this.windowMs) return { allowed: false, first: false };
      this.blocked.set(key, now);
      return { allowed: false, first: true };
    }
    recent.push(now);
    this.hits.set(key, recent);
    this.blocked.delete(key); // đã được dùng lại: lần chặn sau là một đợt mới, lại được báo
    return { allowed: true, first: false };
  }

  /** Dọn các khóa đã hết hạn (gọi thỉnh thoảng cho khỏi phình bộ nhớ). */
  sweep(now: number): void {
    for (const [k, v] of this.hits) if (v.every((t) => now - t >= this.windowMs)) this.hits.delete(k);
    for (const [k, t] of this.blocked) if (now - t >= this.windowMs) this.blocked.delete(k);
  }
}

/** Mỗi khóa chỉ được `true` một lần trong `windowMs` (dùng cho các câu nhắc chỉ nói một lần mỗi nửa ngày). */
export class OncePer {
  private readonly last = new Map<string, number>();

  constructor(private readonly windowMs: number) {}

  take(key: string, now: number): boolean {
    const at = this.last.get(key);
    if (at !== undefined && now - at < this.windowMs) return false;
    if (this.last.size > 2000) for (const [k, t] of this.last) if (now - t >= this.windowMs) this.last.delete(k);
    this.last.set(key, now);
    return true;
  }
}

/** Số lệnh tối đa trợ lý nhận trong MỘT nhóm trong 10 phút, và của MỘT người trong nhóm đó. Vượt thì nhắc một câu rồi im. */
export const GROUP_COMMANDS_PER_WINDOW = 12;
export const PERSON_COMMANDS_PER_WINDOW = 6;
/** Nhóm bật trò chuyện tự nhiên (D215): nói qua nói lại vài câu đã hết 6 lượt nên nới ra, nhưng vẫn phải có trần (nói quá nhiều dễ bị Zalo hạn chế tài khoản). */
export const CHAT_GROUP_PER_WINDOW = 30;
export const CHAT_PERSON_PER_WINDOW = 15;
export const COMMAND_WINDOW_MS = 10 * 60_000;
