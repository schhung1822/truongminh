/**
 * Các loại sự cố của trợ lý Zalo được ghi vào bảng zalo_assistant_issues (docs/DECISIONS.md D130). File thuần, dùng chung
 * cho nơi ghi (issues.ts) và trang Kết nối > Zalo > Hoạt động.
 *
 * `visible`: người ra lệnh có nhận câu báo lỗi không. Loại không hiện ra (visible = false) là lần AI trả lời lệch nhưng
 * trợ lý nhắc lại và làm tiếp được; chúng vẫn được ghi vì nhiều lần lệch là dấu hiệu lời dặn hoặc model cần chỉnh.
 */
export const ISSUE_KINDS = {
  CRASH: {
    label: "Lỗi máy chủ khi xử lý lệnh",
    visible: true,
    advice: "Đọc lỗi gốc. Thiếu bảng hoặc cột nghĩa là máy chủ chưa cập nhật CSDL: chạy lại bash deploy/update-pm2.sh.",
  },
  AI_UNREACHABLE: {
    label: "Không gọi được AI",
    visible: true,
    advice: "Mở chi tiết để đọc lỗi gốc. Kiểm tra token của nhà cung cấp còn không (kie.ai hoặc Anthropic), khóa Anthropic ở Hệ thống > Kết nối > Claude (Anthropic) và tên model chat ở Trợ lý AI (bấm Thử AI). Lỗi mạng lẻ tẻ thì bỏ qua; lỗi 5xx kéo dài là nhà cung cấp đang sập, nên đặt model dự phòng ở nhà cung cấp khác.",
  },
  NOT_UNDERSTOOD: {
    label: "AI trả lời sai quy ước, bot báo chưa hiểu",
    visible: true,
    advice: "Xem câu lệnh và câu AI trả lời: nếu cùng một kiểu câu lệnh hay bị, cần chỉnh lời dặn của trợ lý hoặc đổi model chat.",
  },
  DODGE_FALLBACK: {
    label: "AI không chịu chạy lệnh, bot xin nói lại",
    visible: true,
    advice: "AI tự bảo chưa tra được hoặc hứa kiểm tra rồi dừng, kể cả sau khi được nhắc. Lặp lại nhiều thì đổi model chat.",
  },
  TOO_LONG: {
    label: "Quá số bước cho một tin",
    visible: true,
    advice: "Một tin đòi nhiều việc quá, hoặc AI gọi lặp một lệnh. Nhắn tách từng việc; nếu câu ngắn vẫn bị thì báo người phát triển.",
  },
  TOOL_CRASH: {
    label: "Một lệnh chạy bị lỗi máy chủ",
    visible: true,
    advice: "Đọc tên lệnh và lỗi gốc; thường do dữ liệu của khách hoặc logo đó. Lặp lại thì báo người phát triển kèm dòng này.",
  },
  TASK_FAILED: {
    label: "Việc tạo ảnh không ra ảnh hoặc không gửi được",
    visible: true,
    advice: "Lý do tạo ảnh hỏng xem thêm ở Quản trị > Thống kê, mục Phân tích lỗi tạo ảnh. Gửi không được thì kiểm tra bot còn trong nhóm không.",
  },
  SEND_FAILED: {
    label: "Bot không gửi được tin vào Zalo",
    visible: true,
    advice: "Người ra lệnh không nhận được câu trả lời. Kiểm tra kết nối bot ở Kết nối > Zalo và bot còn trong cuộc chat đó không.",
  },
  IMAGE_LOST: {
    label: "Không tải được ảnh gửi vào bot",
    visible: true,
    advice:
      "Xem lý do ở dòng chi tiết. Ảnh gửi kèm lệnh: bot đã báo người gửi và không làm gì bằng ảnh cũ. Ảnh gửi trong nhóm chưa kèm lệnh: trợ lý thử tải lại khi có lệnh cần ảnh; một loạt ảnh có ảnh hỏng thì các ảnh tải được vẫn dùng và người ra lệnh được báo ảnh nào hỏng. Ảnh HD hay bị thì nhờ gửi tắt HD, và báo người phát triển kèm dòng này.",
  },
  TAG_UNKNOWN: {
    label: "Nhân viên tag trong nhóm nhưng bot không nhận ra tên mình (bot im lặng)",
    visible: true,
    advice: "Xem tin gốc: nếu nhân viên đang gọi bot thì mở bot đó ở Kết nối > Zalo và điền đúng tên bot hiện trên Zalo vào ô Tên bot trên Zalo, hay gặp sau khi đổi bot hoặc đổi tên bot. Nếu họ tag người khác khi trả lời tin của bot thì bỏ qua.",
  },
  CONVERSE_FAILED: {
    label: "Trò chuyện bằng Claude không chạy được (trợ lý làm theo cách cũ)",
    visible: false,
    advice:
      "Người trong nhóm vẫn được trả lời, chỉ là theo kiểu cũ. Đọc chi tiết để biết lỗi gốc: hết tiền hoặc sai khóa thì xử lý ở Hệ thống > Kết nối > Claude (Anthropic). Lẻ tẻ thì bỏ qua.",
  },
  PRICE_UNSOURCED: {
    label: "Trò chuyện: AI nêu số tiền chưa tra (đã chặn)",
    visible: false,
    advice: "Trợ lý đã bắt AI tính lại bằng bảng giá của xưởng trước khi trả lời. Lặp lại nhiều với cùng một kiểu câu hỏi thì báo người phát triển kèm dòng này.",
  },
  BAD_FORMAT: {
    label: "AI trả lời sai quy ước (đã nhắc lại)",
    visible: false,
    advice: "Bot đã nhắc AI viết lại. Thỉnh thoảng thì bình thường; nhiều thì tốn thêm token và chậm hơn, nên xem lại model chat.",
  },
  DODGE: {
    label: "AI định né lệnh (đã nhắc lại)",
    visible: false,
    advice: "Bot đã nhắc AI chạy lệnh. Thỉnh thoảng thì bình thường; nhiều thì nên xem lại model chat.",
  },
  WRONG_TOOL: {
    label: "AI định tạo ảnh khi chỉ được hỏi giá (đã chặn)",
    visible: false,
    advice: "Bot đã chặn lệnh tạo ảnh và nhắc AI dùng lệnh tính giá, không tốn lượt nào. Lặp lại nhiều thì nên xem lại model chat.",
  },
  BAD_ARGS: {
    label: "AI đưa tham số sai cho lệnh",
    visible: false,
    advice: "Bot đã báo lại để AI sửa. Nếu một lệnh hay bị sai cùng một tham số thì mô tả lệnh đó cần viết rõ hơn.",
  },
  ANALYSIS_FAILED: {
    label: "Bước phân tích bằng Claude không chạy được (trợ lý làm theo cách cũ)",
    visible: false,
    advice:
      "Trợ lý vẫn trả lời bằng model chat thường nên người ra lệnh không thấy lỗi, nhưng lệnh đó KHÔNG được phân tích trước. Đọc chi tiết: sai khóa Anthropic (Hệ thống > Kết nối > Claude (Anthropic), bấm Kiểm tra kết nối), tài khoản Anthropic hết tiền, sai tên model phân tích (Trợ lý AI > Phân tích yêu cầu tạo ảnh, bấm Thử AI), hoặc Anthropic quá tải. Lẻ tẻ thì bỏ qua; liên tục thì sửa cấu hình.",
  },
  ANALYSIS_UNSURE: {
    label: "Lệnh tạo ảnh chưa chắc chắn, trợ lý hỏi xác nhận trước khi làm",
    visible: false,
    advice:
      "Bước phân tích tự nhận chưa chắc về lệnh, hoặc cho rằng tin đó không phải yêu cầu tạo ảnh mà trợ lý thường vẫn định tạo ảnh: trợ lý đã hỏi lại thay vì làm luôn, chưa tốn lượt nào. Xem câu lệnh và phần phân tích ở chi tiết; cùng một kiểu câu hay bị thì bản khai năng lực (lib/zalo/agent/mcp/manifest.ts) cần thêm ví dụ cho kiểu câu đó.",
  },
} as const satisfies Record<string, { label: string; visible: boolean; advice: string }>;

export type IssueKind = keyof typeof ISSUE_KINDS;

/** Nhãn của một loại sự cố; loại lạ (dòng cũ của bản sau này) thì hiện nguyên mã. */
export function issueKindInfo(kind: string): { label: string; visible: boolean; advice: string } {
  return (ISSUE_KINDS as Record<string, { label: string; visible: boolean; advice: string }>)[kind] ?? { label: kind, visible: true, advice: "" };
}

/** Gom số lần theo loại: loại người dùng thấy đứng trước, rồi theo số lần giảm dần. */
export function summarizeIssues(groups: { kind: string; count: number }[]): { kind: string; label: string; visible: boolean; advice: string; count: number }[] {
  return groups
    .filter((g) => g.count > 0)
    .map((g) => ({ kind: g.kind, count: g.count, ...issueKindInfo(g.kind) }))
    .sort((a, b) => Number(b.visible) - Number(a.visible) || b.count - a.count || a.label.localeCompare(b.label, "vi"));
}
