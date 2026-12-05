/**
 * Loại bài của kịch bản chăm sóc nhóm. AI gắn loại cho từng bài khi lên kịch bản (trường "topic" trong JSON), để trang
 * Hiệu quả so được loại bài nào kéo khách phản hồi. Bài cũ, bài thêm tay chưa có loại thì tính là "Khác".
 */
export const CARE_TOPICS = {
  MEO: "Mẹo, kiến thức",
  MAU_MOI: "Mẫu mới, ý tưởng",
  DIP_LE: "Dịp lễ, mùa vụ",
  UU_DAI: "Ưu đãi",
  TUONG_TAC: "Hỏi ý kiến khách",
  CHAM_SOC: "Hỏi thăm, chăm sóc",
} as const;

export type CareTopic = keyof typeof CARE_TOPICS;

export const CARE_TOPIC_KEYS = Object.keys(CARE_TOPICS) as CareTopic[];

/** Đọc loại bài AI trả về (chịu được chữ thường, gạch nối, khoảng trắng); không nhận ra thì trả null. */
export function normalizeTopic(raw: unknown): CareTopic | null {
  if (typeof raw !== "string") return null;
  const key = raw.trim().toUpperCase().replace(/[\s-]+/g, "_");
  return (CARE_TOPIC_KEYS as string[]).includes(key) ? (key as CareTopic) : null;
}

export function topicLabel(topic: string | null | undefined): string {
  return topic && topic in CARE_TOPICS ? CARE_TOPICS[topic as CareTopic] : "Khác";
}
