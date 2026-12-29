/**
 * Hướng dẫn ngắn của trợ lý khi nhân viên tag mà không nói gì hoặc gõ "@bot /help" trong nhóm. Phần thuần, có test.
 */
import { MAX_STYLES } from "@/lib/design/stylize";

export const AGENT_HELP_LINES = [
  "Em là trợ lý của xưởng, anh/chị tag em rồi nói việc cần làm bằng lời thường, ví dụ:",
  '• Chưa biết gõ sao: nhắn "mẫu lệnh", em gửi sẵn tin để chép rồi sửa tên.',
  '• Gõ tắt: gửi ảnh logo kèm "toàn bộ chất liệu, anh Hùng, adidas" (khách, thương hiệu). Thay chữ đầu bằng "AI chọn" để AI chỉ chọn vài chất liệu hợp logo.',
  '• Muốn thấy đúng phần decal sẽ cắt (caro, dải màu, họa tiết): nói thêm cỡ logo, ví dụ "làm các chất liệu cho logo này, rộng 3cm". Em vẽ logo đúng cỡ đó, họa tiết giữ đúng cỡ thật (tính lượt như ảnh thường).',
  '• "Tạo ảnh cho khách Minh theo mẫu khách từng ưng": em xem lịch sử rồi làm (việc nhiều ảnh em hỏi trước).',
  `• "Số 3 và 14": cách điệu logo trên các mẫu đó (số in trên catalog vừa gửi, đánh liên tục qua mọi ảnh), mỗi mẫu một ảnh 4 ý tưởng, logo gốc giữ nguyên, mỗi ý thêm một chi tiết khác nhau. Thêm "làm 12 mẫu" nếu muốn nhiều hơn (tối đa ${MAX_STYLES}), nói ngành hàng nếu không phải thời trang, hoặc "làm móc khóa" nếu muốn xem logo trên sản phẩm.`,
  '• "Thích mẫu 3 và 5": lưu các mẫu khách ưng (số in trên ảnh em vừa gửi) vào thư mục Yêu thích của khách, để lần sau làm đúng gu.',
  '• "Thêm 10 ý tưởng từ mẫu 1 và 8": em xem đúng các mẫu đó rồi nghĩ tiếp. Nhắn gọn "3 và 7, tiếp tục đi" hay chỉ "tiếp tục đi" cũng được: không nói số lượng thì em làm bằng lượt trước.',
  '• "Mẫu 8 cho ruột đặc lại", "mẫu 8 làm sang chất liệu số 12": em sửa đúng mẫu đó, phần khác giữ nguyên. "Bỏ mẫu 2 và 5, ra thêm đi": em nghĩ ý mới, tránh kiểu hai mẫu đó.',
  '• "Số 5 cách điệu 8 mẫu, giữ nguyên logo, chỉ đổi cắt xẻ bên trong": em giữ đúng dáng logo. Muốn logo nằm trên tấm, nhãn, khung thì nói "đặt trên tấm nền". Có ảnh mẫu thì gửi kèm rồi nói "theo phong cách ảnh mẫu này".',
  '• Logo gốc: gửi ảnh logo rồi nói "đây là logo gốc của Gió"; từ đó làm gì cho Gió em dùng bản đó, không hỏi chọn bản.',
  '• Làm logo theo ảnh mẫu: nhắn "theo mẫu", rồi gửi lần lượt ảnh mẫu, ảnh logo, tên khách và thương hiệu. Sau đó gửi ảnh sản phẩm KÈM "gắn logo lên sản phẩm này" hoặc "gắn mẫu 3 lên áo này" (thêm chỗ gắn: "ngực trái", "góc trên bên phải, nhỏ"); em không tự lấy ảnh cũ trong nhóm. Gửi ảnh sản phẩm kèm "gắn logo gốc Gió lên áo này" để gắn thẳng logo gốc; "tự tạo ảnh áo thun trắng rồi gắn logo Gió" nếu chưa có ảnh sản phẩm (em vẽ sản phẩm và gắn trong một ảnh); gửi ảnh logo kèm "xem hình logo này gắn trên tay áo khoác gió" để gắn chính hình đó; gửi cả ảnh logo lẫn ảnh sản phẩm rồi nhắn "xem logo trên gắn lên tay áo phao như ảnh" thì em tự nhìn ảnh nào là logo, ảnh nào là sản phẩm.',
  '• "Báo giá số 14, logo rộng 5 cm, 1000 cái", "tính giá mẫu vừa thiết kế, cao 3 cm" hoặc "tính giá logo Gió bằng ZY-12, rộng 4,5 cm"; xong nhắn "lưu báo giá" để lưu.',
  '• "Khách Lascote từng làm gì?", "gửi lại mẫu lần trước", "xong chưa?", "còn bao nhiêu lượt?".',
  '• Hỏi kỹ thuật: "mẫu dày 0.3 mm khắc được không?".',
  '• Kịch bản chăm sóc (nhắn riêng cho em hoặc trong nhóm nội bộ): "lên kịch bản nhóm Gió 2 ngày, chủ đề Giáng sinh", rồi "xem B2", "duyệt B1 B2", "sửa B2 ngắn hơn", "bỏ B5", "đăng B1 ngay".',
  "• Ảnh, logo gửi trong nhóm phải kèm tag em thì em mới thấy. Ngại tag thì nhắn riêng cho em, thêm \"xong gửi vào nhóm <tên nhóm>\" là em giao kết quả vào nhóm.",
  "Nhắn riêng cho em /help để xem hướng dẫn đầy đủ kèm câu mẫu.",
];
export const AGENT_HELP = AGENT_HELP_LINES.join("\n");

/** Dòng nào của hướng dẫn chỉ đúng ở chat riêng với bot (kịch bản chăm sóc, nhờ gửi sang nhóm, /help): trợ lý trên tài khoản cá nhân chỉ làm trong nhóm. */
const BOT_ONLY_LINE = /Kịch bản chăm sóc|Ảnh, logo gửi trong nhóm phải kèm tag|Nhắn riêng cho em \/help/;

/** Trong nhóm nội bộ của Zalo cá nhân thì làm được cả kịch bản chăm sóc (D180). */
const INTERNAL_CARE_LINE = '• Kịch bản chăm sóc: "xem kịch bản", "lên kịch bản nhóm Gió", "xem B2" (đủ chữ và ảnh), "duyệt B1 B2", "sửa B2 ngắn hơn", "đăng B1 ngay".';

/**
 * Hướng dẫn ngắn trong nhóm. Tài khoản Zalo cá nhân (D166): bỏ các việc chỉ làm ở chat riêng với bot, và nói đúng quy tắc về
 * ảnh. `internal` = nhóm nội bộ của xưởng. `open` = người chưa ghép nối trong nhóm cũng ra lệnh được (D199).
 */
/** Nhóm bật trò chuyện tự nhiên (D215). */
const TALK_LINE = '• Cứ nói chuyện với em như với người trong nhóm, không cần đúng mẫu câu: hỏi ý kiến, nhờ so sánh, gửi ảnh nhờ xem giúp, hay nhờ mấy việc trong một tin.';
const TALK_LINE_INTERNAL = `${TALK_LINE} Chuyện ngoài công việc em cũng trả lời.`;

export function agentHelp(personal: boolean, internal = false, open = false, talks = false): string {
  if (!personal) return AGENT_HELP;
  return [
    ...AGENT_HELP_LINES.filter((l) => !BOT_ONLY_LINE.test(l)),
    `• ${open ? "Ai trong nhóm tag em cũng ra lệnh được, và cả" : "Cả"} nhóm chung một mạch việc: người sau cứ nói tiếp việc của người trước ("làm tiếp mẫu 3", "đổi sang chất liệu da"), không cần nhắc lại từ đầu. Em làm lần lượt từng lệnh; hai người nói trái nhau thì em theo lời mới nhất; cùng một việc người khác vừa giao thì em hỏi lại trước khi làm thêm. Muốn bỏ việc đang dở để làm lại từ đầu: tag em kèm "/reset" (điều em đã ghi nhớ vẫn còn).`,
    "• Ảnh logo thì anh/chị gửi vào nhóm (không cần tag), rồi tag em kèm lời dặn. Em chỉ dùng ảnh do người ra lệnh, hoặc người đang cùng ra lệnh với em trong nhóm, gửi trong 24 giờ qua.",
    '• Muốn chỉ đúng một ảnh hoặc một tin (kể cả của khách): bấm trả lời (reply) vào tin đó rồi tag em kèm lời dặn, ví dụ "làm tiếp với mẫu này". Em dùng đúng ảnh đó.',
    '• Trả lời (reply) vào tin em gửi thì không cần tag, em vẫn nhận. Trả lời vào ảnh của album nào thì số mẫu anh/chị nói là của album đó; trả lời một ảnh cách điệu rồi nói "tiếp tục đi" thì em làm tiếp từ các mẫu trên đúng ảnh đó. Gửi lại ảnh có khoanh số em cũng hiểu.',
    ...(talks ? [internal ? TALK_LINE_INTERNAL : TALK_LINE] : []),
    '• Em nhớ chuyện của nhóm: hỏi "hôm trước mình chốt mẫu nào", hoặc dặn "nhớ giúp là khách chỉ thích màu vàng đồng". Muốn sửa hay xóa điều em đã nhớ thì nhân viên của xưởng làm trên web, mục Zalo > Trí nhớ nhóm.',
    '• Nhóm có khách đã bật trợ lý có sẵn thư mục khách mang tên nhóm: anh/chị không cần nói tên khách hay thương hiệu, cứ gửi ảnh logo rồi tag em, ví dụ "cho ra toàn bộ chất liệu decal cho logo này". Em tự đặt tên thương hiệu từ logo và tin nhắn trong nhóm (em nói lại để anh/chị xem), chưa chắc thì em hỏi lại. Em chỉ làm việc của khách trong thư mục này.',
    ...(internal ? [INTERNAL_CARE_LINE] : []),
    internal ? "• Việc nhắn riêng (tra cứu riêng, /help) anh/chị nhắn bot trợ lý của xưởng." : "• Việc nhắn riêng (kịch bản chăm sóc, tra cứu riêng, /help) anh/chị nhắn bot trợ lý của xưởng.",
  ].join("\n");
}

