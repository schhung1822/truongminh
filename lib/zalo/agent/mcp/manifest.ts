/**
 * BẢN KHAI NĂNG LỰC TẠO ẢNH của trợ lý Zalo, viết theo khuôn của MCP (Model Context Protocol: mỗi mục giống một phần tử trong kết
 * quả "tools/list" của một máy chủ MCP: name, title, description, inputSchema, annotations, _meta). docs/DECISIONS.md D200.
 *
 * Để làm gì: trong nhóm của tài khoản Zalo cá nhân, trước khi chạy một lệnh tạo ảnh, một model của Claude ĐỌC HỘI THOẠI (kèm ảnh)
 * rồi ĐỐI CHIẾU với bản khai này để chọn đúng việc hệ thống làm được, điền đúng tham số, hoặc hỏi lại / nói thẳng là không làm
 * được (analysis.ts, run.ts). Bản khai là nguồn duy nhất cho bước đó: việc nào không có ở đây thì trợ lý không tạo được.
 *
 * Mỗi mục có lệnh thật tương ứng ở tools.ts (cùng tên, cùng tham số; manifest.test.ts đối chiếu với mã nguồn để hai bên không lệch
 * nhau). Ba mục cuối (hoi_lai, bao_khong_lam_duoc, chuyen_tro_ly) không phải lệnh của hệ thống mà là ba lối ra của bước phân tích.
 * Mọi chốt chặn (vai trò của bot, quyền người ra lệnh, hạn mức, thư mục khách, hỏi xác nhận) vẫn nằm ở runTool: bản khai chỉ để
 * AI hiểu ĐÚNG việc, không cấp thêm quyền nào.
 *
 * File thuần (không đụng CSDL, không gọi mạng), dùng được ở cả trang quản trị để hiện bản khai cho quản trị viên đọc.
 */
import { MAX_SAMPLES, MAX_STYLES } from "@/lib/design/stylize";

/** Lược đồ JSON của một tham số (đủ dùng cho bản khai; không dùng ràng buộc số hay độ dài, máy chủ tự kiểm bằng zod ở tools.ts). */
export type JsonProp = {
  type: "string" | "integer" | "number" | "boolean" | "array" | "object";
  description?: string;
  enum?: string[];
  items?: JsonProp;
  properties?: Record<string, JsonProp>;
  required?: string[];
  additionalProperties?: false;
};

export type JsonObjectSchema = { type: "object"; properties: Record<string, JsonProp>; required?: string[]; additionalProperties: false };

/** Nhóm việc của một mục: tạo ảnh mới (tốn lượt), việc đi sau một lượt ảnh (không tạo ảnh mới), tra cứu bằng ảnh (D210), hay lối ra của bước phân tích. */
export type McpGroup = "tao_anh" | "sau_tao_anh" | "tra_cuu" | "dieu_khien";

export type McpTool = {
  name: string;
  /** tên gọi cho người đọc */
  title: string;
  /** hệ thống LÀM GÌ khi nhận lệnh này */
  description: string;
  inputSchema: JsonObjectSchema;
  /** gợi ý theo chuẩn MCP: lệnh có đổi dữ liệu không, có gửi gì ra ngoài (vào nhóm Zalo) không */
  annotations: { readOnlyHint: boolean; destructiveHint: boolean; idempotentHint: boolean; openWorldHint: boolean };
  _meta: {
    nhom: McpGroup;
    /** tốn bao nhiêu lượt tạo ảnh (mỗi ảnh một lượt, tính vào hạn mức ngày của người phụ trách) */
    ton_luot: string;
    /** lệnh cần ảnh nào trong cuộc chat, và hệ thống tự lấy ảnh theo quy tắc nào */
    can_anh: string;
    /** các cách người ra lệnh hay nói khi muốn việc này */
    khi_dung: string[];
    /** dễ nhầm với việc này nhưng phải dùng mục khác */
    khong_dung: string[];
    /** lời nói mẫu và lời gọi tương ứng */
    vi_du: { noi: string; goi: Record<string, unknown> }[];
  };
};

const str = (description: string): JsonProp => ({ type: "string", description });
const int = (description: string): JsonProp => ({ type: "integer", description });
const num = (description: string): JsonProp => ({ type: "number", description });
const bool = (description: string): JsonProp => ({ type: "boolean", description });
const strList = (description: string): JsonProp => ({ type: "array", description, items: { type: "string" } });
const intList = (description: string): JsonProp => ({ type: "array", description, items: { type: "integer" } });
const obj = (properties: Record<string, JsonProp>, required: string[] = []): JsonObjectSchema => ({ type: "object", properties, ...(required.length ? { required } : {}), additionalProperties: false });

/** Cỡ thật của logo trên decal (D225), chung cho hai lệnh làm catalog. */
const LOGO_SIZE = {
  rong_cm: num('Chiều RỘNG (bề ngang) thật của logo tính bằng cm, CHỈ điền khi họ nói số: "logo này rộng 3cm" → 3, "ngang 30mm" → 3, "cỡ 3x2cm" → rong_cm 3 và cao_cm 2. Có cỡ thì hệ thống tự tính cạnh kia rồi vẽ logo đúng cỡ đó trên từng chất liệu, họa tiết giữ đúng cỡ thật, để thấy đúng phần caro, dải màu, họa tiết sẽ cắt. Họ KHÔNG nói cỡ thì bỏ trống, không hỏi, không tự đoán. Size áo ("áo size 30", "size L"), số đo của túi, chỗ gắn cách mép mấy cm KHÔNG phải cỡ logo.'),
  cao_cm: num("Chiều CAO thật của logo (cm), chỉ khi họ nói. Biết một cạnh là đủ."),
  dai_cm: num('Họ nói "dài N cm": cạnh dài hơn của logo, hệ thống tự biết đó là bề ngang hay bề cao. Chỉ khi họ nói.'),
};

const CREATES = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true } as const;
const WRITES = { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false } as const;
const CONTROL = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false } as const;

/** Ba cách thiết kế dùng chung cho tao_thiet_ke và tao_thiet_ke_tu_catalog (D153, D154). */
const DESIGN_MODES =
  "Có BA cách, chọn theo lời họ: (1) CÁCH ĐIỆU, mặc định: họ không nêu tên một sản phẩm nào (\"thiết kế\", \"cách điệu\", \"làm vài mẫu\", \"cho vài ý tưởng\") thì bỏ trống cả san_pham lẫn y_tuong; hệ thống giữ nguyên logo và chất liệu, vẽ nhiều kiểu khắc / cắt khác nhau, mỗi ảnh tối đa 4 kiểu có đánh số. (2) ĐẶT LÊN MỘT SẢN PHẨM: họ nêu một sản phẩm cụ thể (\"móc khóa\", \"mũ lưỡi trai\") thì san_pham = sản phẩm đó. (3) GỢI Ý SẢN PHẨM: họ hỏi chất liệu này làm được sản phẩm gì thì y_tuong = true và bỏ trống san_pham.";
const SAN_PHAM = str('MỘT sản phẩm cụ thể họ nêu ("móc khóa", "tem nhãn"). Không nêu thì bỏ trống (= cách điệu). Không chép cả câu của họ vào đây.');
const Y_TUONG = bool("true CHỈ khi họ xin gợi ý SẢN PHẨM phù hợp với chất liệu; khi đó bỏ trống san_pham.");
const SO_KIEU = int(`Cách điệu: số kiểu cho MỖI chất liệu, 2 đến ${MAX_STYLES}, mặc định 4 ("10 mẫu", "20 ý tưởng" thì điền số đó). Gọi MỘT lần với đủ số họ xin, kể cả khi quá ${MAX_STYLES} (hệ thống tự giới hạn và báo họ); đừng chia thành nhiều lời gọi.`);
const GHI_CHU_THIET_KE = str('Ý về kiểu dáng hoặc ngành hàng họ nói thêm ("sang trọng", "tối giản", "hãng cà phê", "có khung tròn").');

/** Ba cách làm ảnh cách điệu (D219, D222) và ảnh mẫu khách gửi để làm theo phong cách. */
const CACH: JsonProp = {
  type: "string",
  enum: ["ben_trong", "tam_nen", "tu_do"],
  description:
    'Kiểu CÁCH ĐIỆU. BỎ TRỐNG khi họ không dặn kiểu nào: hệ thống giữ nguyên logo gốc và mỗi mẫu thêm một ý khác nhau ở ngoài, ở trong hay ở một điểm nhỏ. "ben_trong" = giữ nguyên hình dáng logo, chỉ đổi cách cắt / khắc BÊN TRONG hình: khi họ nói "không thay đổi hình thức logo, chỉ thay đổi cắt xẻ bên trong", "giữ nguyên dáng con gà"; hoặc ảnh mẫu họ gửi cho thấy cùng một hình đứng một mình, mỗi mẫu chỉ khác đường cắt, sọc, vảy, mảng đặc rỗng ở trong. Chỉ dặn "giữ logo gốc", "đừng vẽ khác logo" mà không nhắc phần bên trong thì là kiểu mặc định, không phải "ben_trong". "tam_nen" = đặt logo trên tấm, nhãn, khung: CHỈ khi chính họ nói muốn tấm, nhãn, khung, hoặc ảnh mẫu là logo nằm trên các tấm. "tu_do" = kiểu mặc định đó, ghi rõ khi họ chê đặt logo vào khuôn, chê vẽ khác logo gốc quá, bảo sáng tạo hơn, đổi khác lượt trước. Nhìn ảnh mẫu vẫn không rõ: bỏ trống.',
};
const ANH_MAU = bool(
  "true khi họ gửi (hoặc đang reply vào) ẢNH MẪU của nơi khác và muốn cách điệu theo PHONG CÁCH ảnh đó: hệ thống tự lấy ảnh họ reply, không thì mọi ảnh mẫu họ vừa gửi (tối đa 3, một ảnh có thể là bảng nhiều mẫu nhỏ). Ghi loại các ảnh đó là MAU_THAM_CHIEU ở phan_tich.anh, kể cả khi ảnh là bảng các logo của hãng khác.",
);
const THEO_ANH_MAU = 'Vừa ra lệnh cách điệu xong, họ gửi ảnh mẫu để nói rõ ý ("ý tôi là thế này", "làm như vầy cơ"): gọi LẠI đúng lệnh vừa rồi (cùng chất liệu, cùng so_kieu, chép lại lời dặn cũ vào ghi_chu) với anh_mau = true và cach theo ảnh mẫu';

/** Các logo bước phân tích NHÌN THẤY trong ảnh đính kèm: khuôn chung của tao_catalog_tu_anh_chup (D202) và luu_logo (D209). */
const PHOTO_LOGOS: JsonProp = {
  type: "array",
  description:
    "Mỗi logo KHÁC NHAU một dòng, tối đa 8 dòng. Cùng một logo xuất hiện ở nhiều ảnh (chụp lại, góc khác, bản to bản nhỏ, màu khác) chỉ ghi MỘT dòng, chọn ảnh rõ nhất, thẳng nhất, ít bị che nhất. Hai logo khác nhau trong cùng một ảnh thì HAI dòng cùng số ảnh, mỗi dòng một vùng. Không liệt kê thứ không phải logo cần làm (chữ của cuốn sổ, bao bì, mặt bàn lọt vào ảnh).",
  items: {
    type: "object",
    properties: {
      anh: int("Số của ảnh đính kèm có logo này (Ảnh 1 thì điền 1)."),
      ten: str(
        'Tên gọi của logo; sẽ thành tên thương hiệu của logo trong thư mục khách (và tên album gửi vào nhóm khi làm catalog). Lấy chữ đọc được trên logo ("Sey Active"); người ra lệnh nêu tên thì dùng tên họ nêu. Các logo trong cùng một lệnh phải có tên KHÁC NHAU: nhiều logo cùng chữ thì thêm vài chữ phân biệt. Ảnh có ĐÁNH SỐ hay ghi mã cạnh từng logo (71, 75, A1) thì dùng chính số hay mã đó ("Gió Sport 71", "Gió Sport 75"), để người ra lệnh gọi lại đúng logo theo số họ thấy trên ảnh; không có thì theo hình dáng ("Sey Active khiên", "Sey Active chữ ký", "Sey Active nhãn chữ nhật"). Logo không có chữ thì tả ngắn hình ("Logo chữ S lồng A").',
      ),
      mo_ta: str("Tả CHÍNH logo này để máy vẽ lại cho đúng: chữ trên logo chép nguyên văn từng dòng (đúng hoa thường, dấu chấm, dấu gạch), hình hay biểu tượng, bố cục (trên dưới, trái phải), kiểu chữ (viết tay liền nét, in đậm, có chân), khung hay đường viền nếu là một phần của logo, màu của logo."),
      bo_qua: str(
        "Những thứ nằm trong vùng ảnh đó nhưng KHÔNG thuộc logo, máy phải bỏ đi. Nêu cụ thể thứ bạn thấy: tấm nhựa trong hay miếng lót cắt thừa quanh logo, giấy đế, nền (mặt bàn, vải, da, bìa sổ), chữ hay hoa văn của vật nằm dưới, logo khác nằm cạnh, tay người, băng dính, bóng đổ, vệt loá.",
      ),
      vung: {
        type: "array",
        items: { type: "integer" },
        description:
          "Khung bao quanh logo này trong ảnh, theo PHẦN TRĂM kích thước ảnh: [trái, trên, phải, dưới], mỗi số từ 0 đến 100, góc trên bên trái của ảnh là 0, 0. Lấy rộng ra một chút: thà thừa nền còn hơn cắt mất nét. Logo chiếm gần hết ảnh thì bỏ trống. PHẢI điền khi ảnh có từ hai logo trở lên.",
      },
      dang_nhan: bool(
        "true khi logo là một NHÃN / HUY HIỆU có hình dáng riêng (khiên, tròn, chữ nhật bo góc, có viền bao) và hình dáng, đường viền ấy là một phần của thiết kế. Bỏ trống khi logo chỉ là chữ hay hình rời, còn tấm phía sau chỉ là vật mang (nhựa trong, miếng lót cắt thừa, đề can chưa bóc).",
      ),
      anh_sach: bool("true CHỈ khi ảnh đó đã là một TỆP LOGO sạch (bản vẽ, ảnh xuất từ máy, nền trơn một màu; không phải ảnh chụp vật thật) và cả ảnh chỉ có đúng logo này: hệ thống dùng nguyên ảnh, không vẽ lại, không tốn thêm lượt. Ảnh chụp vật thật thì bỏ trống."),
    },
    required: ["anh", "ten", "mo_ta"],
    additionalProperties: false,
  },
};

export const IMAGE_MANIFEST: readonly McpTool[] = [
  {
    name: "tao_catalog",
    title: "Làm catalog: xem logo trên các mẫu chất liệu",
    description:
      "Đặt logo lên nhiều mẫu chất liệu của xưởng. Kết quả là các ảnh catalog, mỗi ảnh nhiều ô, mỗi ô một chất liệu có in số, để khách chọn chất liệu ưng. Đây là bước ĐẦU TIÊN với một logo mới: ảnh logo được lưu thành logo của khách. Trong nhóm có thư mục khách, hệ thống tự biết khách và tự đọc tên thương hiệu từ ảnh và tin nhắn, đọc không ra thì tự hỏi. Một lệnh làm được cho NHIỀU logo đã có (tham số logos): mỗi logo một catalog riêng, gửi về nhóm thành một album riêng kèm tên logo đó.",
    inputSchema: obj({
      logo: str('MỘT logo ĐÃ CÓ trong hệ thống: mã L hoặc tên thương hiệu. Bỏ trống = lấy ẢNH VỪA GỬI làm logo mới (hoặc logo của thư mục khách khi không có ảnh nào). Họ vừa gửi ảnh logo và nói "mã này", "mẫu này", "logo này" kèm tên một thương hiệu ĐÃ CÓ logo khác: ảnh đó là logo MỚI của thương hiệu ấy, bỏ trống logo và đưa tên vào thuong_hieu.'),
      logos: strList('NHIỀU logo ĐÃ CÓ cùng một lúc: tên thương hiệu (hoặc mã L) của TỪNG logo, tối đa 8. Dùng khi họ muốn cùng việc này cho từ hai logo trở lên ("làm cả 2 đi", "làm hết các logo trên", "cả hai logo đều lên toàn bộ chất liệu"): điền ĐỦ mọi logo họ nói tới, không làm riêng một logo rồi bỏ các logo còn lại. Tên lấy đúng như hệ thống đã gọi (trong mạch việc, trong dòng catalog của bối cảnh, trong hồ sơ thư mục khách). Khi dùng logos thì bỏ trống logo.'),
      khach: str("Tên khách của logo mới. Trong nhóm: bỏ trống (hệ thống lấy theo nhóm / thư mục khách)."),
      thuong_hieu: str("Tên thương hiệu của logo mới, CHỈ điền khi người ra lệnh hoặc tin trong nhóm nói rõ tên, hoặc bạn đọc được tên viết rõ ràng trên chính ảnh logo. Không chắc thì bỏ trống."),
      kieu: { type: "string", enum: ["ai_chon", "bo_mac_dinh", "trang_mau", "tat_ca"], description: 'Chọn chất liệu nào: "tat_ca" (MẶC ĐỊNH: toàn bộ chất liệu của xưởng. Xưởng gần như luôn muốn xem logo trên MỌI chất liệu, nên dùng kiểu này khi họ nói "làm catalog", "lên mẫu chất liệu", "tạo trên các loại decal / chất liệu mà tôi có", "toàn bộ", hoặc không nói gì về việc chọn chất liệu), "ai_chon" (CHỈ khi họ nhờ CHỌN GIÚP: "AI chọn chất liệu", "chọn giúp vài chất liệu hợp logo", "gợi ý chất liệu phù hợp"; khi đó AI chỉ lấy vài chất liệu hợp nhất), "bo_mac_dinh" (họ nói "bộ mặc định"), "trang_mau" (họ nêu tên trang mẫu, điền ở trang_mau).' },
      trang_mau: strList("Tên các trang mẫu họ nêu (xem danh sách trang mẫu trong bối cảnh). Có thì kieu là trang_mau."),
      ...LOGO_SIZE,
    }),
    annotations: CREATES,
    _meta: {
      nhom: "tao_anh",
      ton_luot: "Mỗi ảnh catalog một lượt; số ảnh theo số chất liệu (toàn bộ chất liệu, là mặc định: nhiều ảnh; AI chọn: ít ảnh). Họ có nói cỡ logo (rong_cm, cao_cm, dai_cm) thì số lượt vẫn vậy.",
      can_anh: "Logo mới: MỘT ảnh logo sạch (tệp logo, nền trơn), hệ thống lấy Ảnh 1 (ảnh được reply, không thì ảnh mới nhất của người ra lệnh trong 24 giờ) và dùng NGUYÊN ảnh đó. Logo đã có: không cần ảnh.",
      khi_dung: ['Gửi ảnh logo kèm "làm catalog", "lên mẫu chất liệu", "xem logo này trên các chất liệu", "làm mẫu cho logo này"', "Khách mới, logo mới, chưa có gì để chọn", 'Logo đã có mà muốn xem lại trên bộ chất liệu khác ("làm catalog logo Gió với trang mẫu Da")', 'Trợ lý vừa nêu hay vừa làm NHIỀU logo đã có và họ bảo làm cho tất cả ("làm cả 2 đi", "đúng rồi làm đi" sau khi trợ lý nêu hai logo, "làm hết"): MỘT lời gọi với logos = đủ tên các logo đó'],
      khong_dung: [
        "Ảnh là ảnh CHỤP một logo / nhãn thật có nền, tấm lót hay vật thừa; hoặc họ gửi NHIỀU ảnh logo; hoặc một ảnh có NHIỀU logo: tao_catalog_tu_anh_chup (lệnh này chỉ lấy đúng một ảnh và dùng nguyên cả ảnh đó làm logo)",
        'Họ CHỈ nhờ lưu logo ("lưu lại logo này", "lưu các logo này vào thư mục khách"), không nhờ làm catalog hay ảnh nào: luu_logo',
        "Đã có catalog và họ chọn số mẫu để thiết kế: tao_thiet_ke_tu_catalog",
        "Có ảnh mẫu tham chiếu (tấm logo thành phẩm của nơi khác) và họ muốn làm theo kiểu đó: tao_logo_theo_mau",
        "Họ muốn thấy logo trên một sản phẩm (áo, túi, mũ): gan_logo_len_san_pham",
        "Ảnh 1 không phải là logo (ảnh sản phẩm, ảnh chụp màn hình): đừng làm catalog cho ảnh đó, hoi_lai nhờ họ reply vào đúng ảnh logo",
      ],
      vi_du: [
        { noi: "(gửi ảnh logo) làm catalog cho logo này", goi: {} },
        { noi: "làm catalog logo này với toàn bộ chất liệu, thương hiệu Gió", goi: { thuong_hieu: "Gió", kieu: "tat_ca" } },
        { noi: "(gửi ảnh logo) tạo mẫu này trên các loại decal bên mình có", goi: { kieu: "tat_ca" } },
        { noi: "(gửi ảnh logo) chọn giúp anh mấy chất liệu hợp với logo này", goi: { kieu: "ai_chon" } },
        { noi: "(gửi ảnh logo) làm các chất liệu decal cho logo này rộng 3cm", goi: { kieu: "tat_ca", rong_cm: 3 } },
        { noi: "(vừa gửi ảnh logo mới; thương hiệu Gió đã có một logo khác) lên các mẫu decal của mã này, thương hiệu Gió, rộng 3cm", goi: { thuong_hieu: "Gió", kieu: "tat_ca", rong_cm: 3 } },
        { noi: "làm lại catalog logo Gió, logo ngang 4,5cm", goi: { logo: "Gió", rong_cm: 4.5 } },
        { noi: "làm lại catalog logo Gió bằng trang mẫu Da và Mica", goi: { logo: "Gió", kieu: "trang_mau", trang_mau: ["Da", "Mica"] } },
        { noi: "(hệ thống đã có hai logo Sey Active khiên và Sey.Active chữ ký) làm cả 2 đi", goi: { logos: ["Sey Active khiên", "Sey.Active chữ ký"], kieu: "tat_ca" } },
      ],
    },
  },
  {
    name: "tao_catalog_tu_anh_chup",
    title: "Làm catalog cho các logo trong ảnh chụp (nhiều ảnh, nhiều logo, ảnh có vật thừa)",
    description:
      "Làm catalog chất liệu cho TỪNG logo bạn NHÌN THẤY trong các ảnh đính kèm: mỗi logo một catalog riêng, gửi về nhóm thành một album riêng kèm tên logo đó. Với từng logo, hệ thống cắt vùng ảnh có logo, nhờ AI VẼ LẠI thành một bản logo phẳng và sạch (bỏ nền, bỏ tấm nhựa hay miếng lót cắt thừa phía sau, bỏ vật thừa, bóng đổ, vệt loá), lưu thành logo của khách dưới tên bạn đặt, rồi đặt lên các mẫu chất liệu. Lệnh này dùng được MỌI ảnh đính kèm, không chỉ Ảnh 1. Hệ thống không tự nhìn lại ảnh: logo nào bạn không liệt kê thì không được làm, thứ gì bạn không dặn bỏ thì có thể bị vẽ vào logo.",
    inputSchema: obj(
      {
        logos: PHOTO_LOGOS,
        khach: str("Tên khách của các logo. Trong nhóm: bỏ trống (hệ thống lấy theo nhóm / thư mục khách)."),
        kieu: { type: "string", enum: ["ai_chon", "bo_mac_dinh", "trang_mau", "tat_ca"], description: 'Chọn chất liệu nào cho MỖI logo: "tat_ca" (MẶC ĐỊNH: toàn bộ chất liệu của xưởng. Xưởng gần như luôn muốn xem logo trên MỌI chất liệu, nên dùng kiểu này khi họ nói "làm catalog", "lên mẫu chất liệu", "tạo trên các loại decal / chất liệu mà tôi có", "toàn bộ", hoặc không nói gì về việc chọn chất liệu), "ai_chon" (CHỈ khi họ nhờ CHỌN GIÚP: "AI chọn chất liệu", "chọn giúp vài chất liệu hợp logo", "gợi ý chất liệu phù hợp"; khi đó AI chỉ lấy vài chất liệu hợp nhất), "bo_mac_dinh" (họ nói "bộ mặc định"), "trang_mau" (họ nêu tên trang mẫu, điền ở trang_mau).' },
        trang_mau: strList("Tên các trang mẫu họ nêu. Có thì kieu là trang_mau."),
        ...LOGO_SIZE,
      },
      ["logos"],
    ),
    annotations: CREATES,
    _meta: {
      nhom: "tao_anh",
      ton_luot: "Mỗi logo: một lượt vẽ lại sạch (logo trong ảnh chụp; tệp logo sạch thì không tốn) cộng số ảnh catalog của logo đó. Hệ thống nêu lại tên từng logo vào nhóm rồi làm luôn, không hỏi lại: chưa chắc về danh sách logo (logo nào là của khách, hai ảnh có cùng một logo không) thì ghi chac_chan là thap để hệ thống hỏi xác nhận trước.",
      can_anh: "Mọi ảnh đính kèm của lượt này (tối đa 8 ảnh); bạn ghi số ảnh cho từng logo. Không có ảnh đính kèm thì không gọi được lệnh này.",
      khi_dung: [
        'Họ gửi NHIỀU ảnh logo một lúc rồi bảo "làm catalog", "lên chất liệu", "tạo mẫu cho các logo này", "làm hết các logo trên"',
        "Một ảnh có từ HAI logo trở lên và họ muốn làm chất liệu cho các logo trong ảnh",
        'Ảnh CHỤP một logo / nhãn / tem thật (đề can, nhãn ép nhiệt, huy hiệu, nhãn dệt) có nền, có tấm nhựa hay miếng lót cắt thừa, có vật thừa, chụp nghiêng hoặc bị loá, và họ muốn làm catalog / làm các chất liệu / "tạo lại", "làm lại" logo đó',
        'Họ chỉ vào ảnh chụp nhãn thành phẩm của CHÍNH khách này và nói "tạo lại trên mẫu này", "làm các chất liệu cho mẫu này": logo cần làm là các logo TRONG ảnh đó',
      ],
      khong_dung: [
        "Chỉ MỘT ảnh, là tệp logo sạch (nền trơn, không phải ảnh chụp vật thật), một logo: tao_catalog (dùng nguyên tệp, không tốn lượt vẽ lại)",
        "Logo đã có trong hệ thống (họ nêu tên thương hiệu, hoặc hồ sơ thư mục khách có logo đó) và họ không gửi ảnh mới: tao_catalog kèm tham số logo",
        'Các logo trong ảnh ĐÃ ĐƯỢC LƯU ở lượt trước (mạch việc có tin trợ lý báo "đã lưu ... logo" kèm tên từng logo) và giờ họ bảo làm catalog cho chúng ("làm catalog cho các logo vừa lưu", "làm catalog logo Gió Sport 71"): tao_catalog với logos (hoặc logo) = đúng các tên đã lưu. Không tách lại từ ảnh: tách lại là vẽ lại lần nữa, tốn lượt và sinh logo trùng',
        'Họ CHỈ nhờ lưu logo ("lưu lại logo này", "lưu các logo này vào thư mục khách"), không nhờ làm catalog hay ảnh nào: luu_logo',
        "Có ảnh LOGO của khách và một ảnh MẪU của nơi khác, họ muốn làm logo ấy THEO KIỂU của mẫu: tao_logo_theo_mau",
        "Ảnh là sản phẩm (áo, túi, mũ) để gắn logo lên: gan_logo_len_san_pham",
        "Logo trong ảnh quá mờ, bị che gần hết, không đọc nổi chữ: hoi_lai, nhờ chụp lại riêng logo đó, thẳng góc, trên nền trơn",
        "Các ảnh đính kèm gửi ở những lúc khác nhau cho những việc khác nhau và không rõ họ muốn làm logo nào: hoi_lai, nêu các logo bạn thấy để họ chọn",
      ],
      vi_du: [
        {
          noi: "(ảnh chụp chữ ký Sey.Active dán trên tấm nhựa trong cắt thừa, đặt trên bìa sổ) làm catalog logo này",
          goi: { logos: [{ anh: 1, ten: "Sey.Active", mo_ta: 'Một dòng chữ viết tay liền nét "Sey.Active", nét mảnh, màu trắng', bo_qua: "tấm nhựa trong hình thang bao quanh chữ, bìa sổ da và chữ BUSINESS dập nổi trên bìa, bóng đổ" }] },
        },
        {
          noi: "(một ảnh chụp hai nhãn nằm cạnh nhau) tạo lại trên mẫu này",
          goi: {
            logos: [
              { anh: 1, ten: "Sey Active khiên", mo_ta: 'Nhãn hình khiên viền mảnh; trên cùng chữ "SEY ACTIVE" uốn cong theo viền, giữa là chữ S lồng chữ A, dưới có một đường gạch đứt', bo_qua: "nền vải đen, vân carbon của nhãn, nhãn chữ nhật nằm bên phải", vung: [4, 18, 48, 88], dang_nhan: true },
              { anh: 1, ten: "Sey Active nhãn chữ nhật", mo_ta: 'Nhãn chữ nhật đứng bo góc; chữ S lồng A ở trên, chữ "SEY ACTIVE" ở dưới', bo_qua: "nền vải đen, vân carbon của nhãn, nhãn hình khiên nằm bên trái", vung: [52, 14, 96, 90], dang_nhan: true },
            ],
          },
        },
        {
          noi: "(gửi 5 ảnh chụp, Ảnh 2 và Ảnh 5 là cùng một logo) tạo lại các mẫu này trên các loại decal mà tôi có",
          goi: { kieu: "tat_ca", logos: [{ anh: 1, ten: "Gió Coffee", mo_ta: "...", bo_qua: "..." }, { anh: 2, ten: "Gió Bakery", mo_ta: "...", bo_qua: "..." }, { anh: 3, ten: "Gió Tea", mo_ta: "...", bo_qua: "..." }, { anh: 4, ten: "Gió House", mo_ta: "...", bo_qua: "..." }] },
        },
      ],
    },
  },
  {
    name: "luu_logo",
    title: "Lưu logo vào thư mục khách, không làm catalog",
    description:
      "LƯU từng logo bạn NHÌN THẤY trong các ảnh đính kèm thành logo của khách để dùng về sau; KHÔNG tạo catalog hay ảnh thiết kế nào. Mỗi logo được lưu thành một thương hiệu riêng dưới tên bạn đặt, để về sau người ra lệnh gọi đúng từng logo theo tên đó. Logo nằm trong ảnh chụp, hoặc nằm chung một ảnh với logo khác, được cắt ra rồi nhờ AI VẼ LẠI thành một bản phẳng và sạch (bỏ nền, miếng lót, vật thừa, bóng đổ); ảnh đã là tệp logo sạch của riêng một logo thì lưu nguyên. Xong, trợ lý báo danh sách đã lưu kèm ảnh các logo vừa vẽ lại để người ra lệnh kiểm. Logo đã lưu từ đúng tấm ảnh đó ở lượt trước thì hệ thống tự bỏ qua, không lưu trùng. Lệnh này dùng được MỌI ảnh đính kèm, không chỉ Ảnh 1. Hệ thống không tự nhìn lại ảnh: logo nào bạn không liệt kê thì không được lưu, thứ gì bạn không dặn bỏ thì có thể bị vẽ vào logo.",
    inputSchema: obj(
      {
        logos: PHOTO_LOGOS,
        khach: str("Tên khách của các logo. Trong nhóm: bỏ trống (hệ thống lấy theo nhóm / thư mục khách)."),
        thuong_hieu: str("Ở bước này LUÔN BỎ TRỐNG: tên của từng logo ghi ở ô ten trong logos (tham số này dành cho nơi trợ lý không nhìn được ảnh). Chỉ một ngoại lệ: logo_goc = true và họ nói tên thương hiệu thì điền tên thương hiệu đó."),
        logo_goc: bool('true CHỈ khi họ nói logo đang lưu là LOGO GỐC của thương hiệu ("lưu logo này làm logo gốc của Gió", "đây là logo gốc, lưu lại"): lưu xong hệ thống đánh dấu luôn. Lưu nhiều logo một lúc thì hệ thống hỏi lại logo nào là logo gốc.'),
      },
      ["logos"],
    ),
    annotations: CREATES,
    _meta: {
      nhom: "tao_anh",
      ton_luot:
        "Mỗi logo nằm trong ảnh chụp, hoặc nằm chung ảnh với logo khác: một lượt vẽ lại sạch. Tệp logo sạch của riêng một logo: không tốn lượt. Không có ảnh catalog nào. Hệ thống nêu lại tên từng logo vào nhóm rồi lưu luôn, không hỏi lại: chưa chắc về danh sách logo (logo nào là của khách, hai ảnh có cùng một logo không) thì ghi chac_chan là thap để hệ thống hỏi xác nhận trước.",
      can_anh: "Mọi ảnh đính kèm của lượt này (tối đa 8 ảnh); bạn ghi số ảnh cho từng logo. Không có ảnh đính kèm thì không gọi được lệnh này.",
      khi_dung: [
        'Họ gửi ảnh logo (một hay nhiều ảnh, hoặc một ảnh có nhiều logo) và CHỈ nhờ lưu: "lưu lại logo này", "lưu các logo này vào thư mục khách", "đây là logo mẫu của khách, em lưu lại", "lưu logo này và logo bên dưới, thương hiệu Gió Sport"',
        'Họ gửi logo để dùng SAU ("lưu trước, khi nào cần anh bảo làm"), chưa muốn tốn lượt làm catalog',
        'Họ gửi ảnh CHỤP một logo và bảo đó là logo gốc ("đây là logo gốc của Gió, lưu lại"): logo_goc = true, thuong_hieu = tên đó',
      ],
      khong_dung: [
        "Họ nhờ LÀM catalog, lên chất liệu, thiết kế hay gắn lên sản phẩm: dùng lệnh tạo ảnh tương ứng (tao_catalog, tao_catalog_tu_anh_chup, tao_logo_theo_mau, gan_logo_len_san_pham). Các lệnh đó tự lưu logo, không cần lưu trước",
        'Một tin vừa nhờ lưu vừa nhờ làm catalog ("lưu lại rồi làm catalog luôn"): tao_catalog_tu_anh_chup hoặc tao_catalog, vì làm catalog đã gồm việc lưu logo',
        'Họ nhờ lưu MẪU ƯNG Ý trong lượt ảnh trợ lý đã gửi ("lưu mẫu 3", "thêm vào yêu thích"): luu_yeu_thich',
        "Ảnh không phải logo của khách (ảnh sản phẩm, ảnh chụp màn hình, ảnh catalog trợ lý đã gửi): hoi_lai, nhờ họ bấm trả lời vào đúng ảnh logo rồi tag trợ lý",
        "Logo trong ảnh quá mờ, bị che gần hết, không đọc nổi chữ: hoi_lai, nhờ chụp lại riêng logo đó, thẳng góc, trên nền trơn",
      ],
      vi_du: [
        {
          noi: "(một tệp logo sạch, nền trắng) lưu lại logo này giúp anh, thương hiệu Gió Coffee",
          goi: { logos: [{ anh: 1, ten: "Gió Coffee", mo_ta: 'Hình hạt cà phê cách điệu màu nâu, bên phải là chữ "GIÓ COFFEE" in đậm không chân', anh_sach: true }] },
        },
        {
          noi: "(một tấm mẫu có ba nhãn xếp dọc, cạnh mỗi nhãn ghi số 71, 75, 77) lưu lại các logo này, logo mẫu của khách, thương hiệu Gió Sport",
          goi: {
            logos: [
              { anh: 1, ten: "Gió Sport 71", mo_ta: 'Chữ G lớn ôm chữ S nét mảnh, phía dưới là chữ "SPORT" giãn cách rộng; màu kem', bo_qua: "miếng nhãn dệt đen và đường chỉ may quanh logo, số 71 ghi bên trái, dòng tiêu đề của tấm mẫu, các nhãn khác", vung: [18, 8, 98, 34] },
              { anh: 1, ten: "Gió Sport 75", mo_ta: 'Chữ G có chân lồng chữ S ở bên trái, một ô vuông nhỏ, rồi chữ "SPORT" giãn cách rộng nằm cùng hàng; màu kem', bo_qua: "miếng nhãn dệt đen và đường chỉ may quanh logo, số 75 ghi bên trái, các nhãn khác", vung: [18, 36, 98, 64] },
              { anh: 1, ten: "Gió Sport 77", mo_ta: 'Chữ G và chữ S có chân đan vào nhau ở bên trái, chữ "SPORT" giãn cách rộng nằm bên phải; màu kem', bo_qua: "miếng nhãn dệt đen và đường chỉ may quanh logo, số 77 ghi bên trái, các nhãn khác", vung: [18, 66, 98, 94] },
            ],
          },
        },
        {
          noi: "(gửi 2 ảnh chụp hai nhãn khác nhau) lưu 2 logo này vào thư mục khách giúp em",
          goi: { logos: [{ anh: 1, ten: "Gió Tea", mo_ta: "...", bo_qua: "..." }, { anh: 2, ten: "Gió House", mo_ta: "...", bo_qua: "..." }] },
        },
        {
          noi: "(gửi ảnh chụp một nhãn) đây là logo gốc của Gió Bakery, lưu lại giúp anh",
          goi: { logos: [{ anh: 1, ten: "Gió Bakery", mo_ta: "...", bo_qua: "..." }], logo_goc: true, thuong_hieu: "Gió Bakery" },
        },
      ],
    },
  },
  {
    name: "dat_logo_goc",
    title: "Đặt (hoặc bỏ) LOGO GỐC của một thương hiệu",
    description:
      "Đánh dấu một logo là LOGO GỐC của thương hiệu trong thư mục khách. Từ đó lệnh nào nói tới thương hiệu ấy mà không chỉ đích danh biến thể (làm logo theo mẫu, catalog, gắn lên sản phẩm) đều dùng logo gốc, không hỏi lại chọn bản nào. Không tạo ảnh mới, không tốn lượt. Logo chỉ bằng ảnh reply / ảnh gửi kèm lời nhắn (logo bỏ trống), hoặc bằng mã / tên (logo). Ảnh gửi kèm mà chưa lưu thì hệ thống lưu NGUYÊN ảnh thành logo rồi đánh dấu. Trợ lý tự trả lời sau khi làm xong.",
    inputSchema: obj({
      logo: str('Mã L hoặc tên logo họ chỉ ("Gió Coffee chữ ký"). Họ reply vào ảnh logo hay ảnh kết quả, hoặc gửi ảnh logo kèm lời nhắn: BỎ TRỐNG.'),
      thuong_hieu: str('Tên thương hiệu họ nói ("logo gốc của Gió Coffee" → "Gió Coffee"): tên chung của thương hiệu, không phải tên biến thể. Họ không nói thì bỏ trống.'),
      bo: bool('true CHỈ khi họ bảo BỎ đánh dấu logo gốc ("bỏ logo gốc của Gió").'),
    }),
    annotations: WRITES,
    _meta: {
      nhom: "sau_tao_anh",
      ton_luot: "Không tốn lượt.",
      can_anh: "Không cần khi họ nêu tên hay mã logo. Chỉ vào ảnh thì là ảnh đang được reply, hoặc ảnh vừa gửi mà họ gọi là \"logo này\", \"ảnh này\".",
      khi_dung: [
        '"Đây là logo gốc của Gió", "đặt logo này làm logo gốc", "lấy ảnh này làm logo gốc cho Gió Coffee"',
        '"Logo gốc của Gió Coffee là bản chữ ký", "từ giờ dùng bản khiên làm logo gốc nhé"',
        '"Bỏ logo gốc của Gió"',
      ],
      khong_dung: [
        "Ảnh là ảnh CHỤP logo thật (nhãn, tem, có nền, vật thừa) cần cắt và vẽ lại: luu_logo với logo_goc = true",
        "Họ chỉ NHỜ LÀM bằng logo gốc (\"làm logo gốc theo mẫu này\", \"gắn logo gốc lên áo\"): gọi lệnh làm tương ứng (tao_logo_theo_mau, gan_logo_len_san_pham), không đánh dấu gì",
        'Họ sửa TÊN thương hiệu trợ lý đọc sai ("tên đúng là X"): sua_thuong_hieu',
        "Họ hỏi logo gốc là logo nào: chuyen_tro_ly",
      ],
      vi_du: [
        { noi: "(reply vào ảnh một logo) đây là logo gốc của Gió", goi: { thuong_hieu: "Gió" } },
        { noi: "logo gốc của Gió Coffee là bản chữ ký nhé", goi: { logo: "Gió Coffee chữ ký", thuong_hieu: "Gió Coffee" } },
        { noi: "(gửi một tệp logo sạch) đặt logo này làm logo gốc", goi: {} },
        { noi: "bỏ logo gốc của Gió đi", goi: { thuong_hieu: "Gió", bo: true } },
      ],
    },
  },
  {
    name: "tim_logo_giong",
    title: "Tìm xem mẫu trong ảnh đã có trong thư mục khách chưa",
    description:
      "Trả lời câu hỏi mẫu / logo trong ảnh ĐÃ CÓ, ĐÃ LÀM, ĐÃ CÓ CATALOG chưa. Hệ thống đem từng mẫu bạn chỉ ra so BẰNG HÌNH với mọi logo đã lưu của khách, rồi báo logo nào trùng hoặc gần giống, logo đó đã có catalog hay ảnh thiết kế nào, làm ngày nào, và cách nhắn để gửi lại. Không tạo ảnh mới. Bạn không cần tự đoán mẫu là logo nào trong hồ sơ thư mục: tên trong hồ sơ không cho biết logo trông thế nào, nên cứ để hệ thống so.",
    inputSchema: obj(
      {
        logos: {
          type: "array",
          description: "Từng mẫu cần tìm, mỗi mẫu KHÁC NHAU một dòng, tối đa 8. Chỉ các mẫu họ đang hỏi: hỏi về một ảnh thì đừng thêm ảnh khác.",
          items: {
            type: "object",
            properties: {
              anh: int("Số của ảnh đính kèm có mẫu này (Ảnh 1 thì điền 1)."),
              ten: str('Cách gọi ngắn để người đọc nhận ra mẫu: chữ đọc được trên logo, kèm vài chữ tả khi có nhiều mẫu cùng chữ ("Gió Sport khiên"). Các mẫu trong một lệnh có tên khác nhau.'),
              vung: {
                type: "array",
                items: { type: "integer" },
                description: "Khung bao quanh mẫu trong ảnh, theo PHẦN TRĂM kích thước ảnh: [trái, trên, phải, dưới], mỗi số từ 0 đến 100. Lấy rộng ra một chút. Mẫu chiếm gần hết ảnh thì bỏ trống. PHẢI điền khi ảnh có từ hai mẫu trở lên.",
              },
            },
            required: ["anh", "ten"],
            additionalProperties: false,
          },
        },
        khach: str("Tên khách cần tìm. Trong nhóm có thư mục khách: bỏ trống."),
      },
      ["logos"],
    ),
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    _meta: {
      nhom: "tra_cuu",
      ton_luot: "Không tốn lượt tạo ảnh.",
      can_anh: "Mọi ảnh đính kèm của lượt này; bạn ghi số ảnh cho từng mẫu. Không có ảnh đính kèm thì không gọi được lệnh này.",
      khi_dung: [
        'Họ gửi hoặc reply vào một ảnh rồi HỎI: "mẫu này có catalog chưa nhỉ", "logo này mình làm chưa", "mẫu này trong thư mục có chưa", "cái này lần trước làm rồi phải không"',
        'Vừa hỏi vừa dặn làm nếu chưa có ("mẫu này có catalog chưa, chưa có thì làm luôn"): tìm TRƯỚC bằng lệnh này, và ghi phần làm catalog vào viec_con_lai',
      ],
      khong_dung: [
        'Họ RA LỆNH làm ("làm catalog mẫu này"), không hỏi: tao_catalog_tu_anh_chup hoặc tao_catalog',
        "Họ hỏi theo TÊN thương hiệu mà không có ảnh nào để so, hoặc hỏi thư mục đang có những gì: chuyen_tro_ly",
        "Họ nhờ gửi lại ảnh của một phiên đã biết mã P: gui_lai_anh",
        "Ảnh là ảnh kết quả trợ lý đã gửi (catalog, thiết kế): bối cảnh đã ghi đó là của logo nào, chuyen_tro_ly",
      ],
      vi_du: [
        { noi: "(gửi ảnh chụp một nhãn vuông) mẫu này có catalog chưa nhỉ?", goi: { logos: [{ anh: 1, ten: "Gió Sport nhãn vuông" }] } },
        { noi: "(một ảnh chụp hai nhãn nằm cạnh nhau) hai cái này mình làm chưa em", goi: { logos: [{ anh: 1, ten: "Gió Sport khiên", vung: [4, 18, 48, 88] }, { anh: 1, ten: "Gió Sport chữ ký", vung: [52, 14, 96, 90] }] } },
      ],
    },
  },
  {
    name: "tao_thiet_ke_tu_catalog",
    title: "Thiết kế từ các mẫu chọn trên catalog",
    description: `Khách đã xem catalog và chọn chất liệu theo SỐ IN TRÊN ẢNH catalog gần nhất của cuộc chat: hệ thống thiết kế logo trên đúng các chất liệu đó. ${DESIGN_MODES}`,
    inputSchema: obj(
      {
        chon: {
          type: "array",
          description: 'Các mẫu được chọn. Catalog đánh số LIÊN TỤC qua mọi ảnh: "số 14", "mẫu 14", "ảnh 14", "số 3 và 14" đều là số mẫu → [{"anh":null,"o":[3,14]}]. Chỉ khi catalog đánh số riêng từng ảnh và họ nói cả ảnh lẫn số ("ảnh 2 số 3, 5") thì [{"anh":2,"o":[3,5]}].',
          items: { type: "object", properties: { anh: int("Số thứ tự ảnh catalog; catalog đánh số liên tục thì bỏ trống."), o: intList("Các số mẫu in trên ảnh.") }, required: ["o"], additionalProperties: false },
        },
        logo: str('Tên logo của catalog họ đang chọn mẫu. CHỈ điền khi bối cảnh ghi vừa có catalog của NHIỀU logo: lấy đúng một tên trong danh sách đó theo lời họ ("số 3 của logo khiên"), hoặc theo ảnh catalog họ đang reply vào (mục NGƯỜI RA LỆNH ĐANG TRẢ LỜI ghi ảnh đó là catalog của logo nào: dùng đúng tên đó, không hỏi lại). Chỉ có một catalog thì bỏ trống.'),
        logos: strList('Làm CÙNG các số mẫu đó trên catalog của NHIỀU logo: tên của TỪNG logo trong danh sách catalog ở bối cảnh. Dùng khi họ nói "cả hai", "làm cả 2 đi", "tất cả các logo", hoặc trả lời "cả hai" cho câu trợ lý vừa hỏi "của logo nào": điền ĐỦ các logo, không làm riêng một logo. Khi dùng logos thì bỏ trống logo.'),
        ma: strList("Mã chất liệu họ nêu thêm ngoài các số đã chọn (ít dùng)."),
        san_pham: SAN_PHAM,
        y_tuong: Y_TUONG,
        so_kieu: SO_KIEU,
        cach: CACH,
        anh_mau: ANH_MAU,
        so_phuong_an: int("Đặt lên sản phẩm: số ảnh cho mỗi chất liệu, mặc định 2."),
        ghi_chu: GHI_CHU_THIET_KE,
      },
      ["chon"],
    ),
    annotations: CREATES,
    _meta: {
      nhom: "tao_anh",
      ton_luot: "Cách điệu: mỗi chất liệu một ảnh cho mỗi 4 kiểu. Đặt lên sản phẩm: số chất liệu x so_phuong_an.",
      can_anh: "Không cần ảnh mới, trừ khi anh_mau = true (ảnh mẫu họ gửi hoặc reply). Cần cuộc chat ĐÃ CÓ catalog do trợ lý làm (xem dòng catalog gần nhất trong bối cảnh).",
      khi_dung: ['Sau catalog, họ nhắn số: "số 3 và 14", "lấy mẫu 5", "ảnh 2 số 4", "thiết kế số 7 làm móc khóa", "khách chọn 2, 9"', "Lượt ảnh gần nhất trợ lý gửi là CATALOG và họ nói ưng / chọn số nào", THEO_ANH_MAU],
      khong_dung: [
        "Vừa có catalog của NHIỀU logo (xem bối cảnh) mà họ chỉ nói số, không reply vào ảnh catalog nào và không rõ của logo nào: hoi_lai, nêu tên các logo để họ chọn một, hoặc chọn tất cả (mỗi catalog đánh số mẫu riêng)",
        "Cuộc chat chưa có catalog: tao_catalog trước, hoặc tao_thiet_ke nếu họ nêu mã chất liệu",
        'Lượt ảnh gần nhất là ảnh CÁCH ĐIỆU hay ảnh THIẾT KẾ mà họ nói thích / ưng / chốt mẫu số mấy: đó là lưu yêu thích (luu_yeu_thich), không phải chọn chất liệu; xin thêm ý tưởng từ mẫu đó thì là phat_trien_mau',
        'Họ muốn GẮN mẫu số mấy lên sản phẩm ("gắn mẫu 3 lên áo này"): gan_logo_len_san_pham',
      ],
      vi_du: [
        { noi: "số 3 và 14", goi: { chon: [{ anh: null, o: [3, 14] }] } },
        { noi: "mẫu 7 làm móc khóa, 3 phương án", goi: { chon: [{ anh: null, o: [7] }], san_pham: "móc khóa", so_phuong_an: 3 } },
        { noi: "số 5 cho 8 kiểu, phong cách tối giản", goi: { chon: [{ anh: null, o: [5] }], so_kieu: 8, ghi_chu: "tối giản" } },
        { noi: "số 31 cách điệu 12 mẫu, không thay đổi hình thức logo con gà, chỉ thay đổi cắt xẻ bên trong", goi: { chon: [{ anh: null, o: [31] }], so_kieu: 12, cach: "ben_trong", ghi_chu: "giữ nguyên hình con gà, chỉ đổi cắt xẻ bên trong" } },
        { noi: "(gửi một bảng mẫu của hãng khác: cùng một con đại bàng, mỗi mẫu xẻ bên trong một kiểu; ngay trước đó trợ lý vừa làm số 31, 12 mẫu) ý tôi là thế này", goi: { chon: [{ anh: null, o: [31] }], so_kieu: 12, cach: "ben_trong", anh_mau: true, ghi_chu: "chỉ đổi cắt xẻ bên trong" } },
        { noi: "số 12 làm 10 mẫu, đừng cho vào khuôn nữa, sáng tạo hơn đi", goi: { chon: [{ anh: null, o: [12] }], so_kieu: 10, cach: "tu_do", ghi_chu: "không đặt vào khuôn, sáng tạo hơn" } },
        { noi: "(vừa có catalog của hai logo) logo khiên lấy số 2 và 6", goi: { chon: [{ anh: null, o: [2, 6] }], logo: "Sey Active khiên" } },
        { noi: '(reply vào một ảnh catalog; mục đang trả lời ghi đó là catalog của logo "Sey.Active chữ ký") cách điệu vài mẫu số 50 đi', goi: { chon: [{ anh: null, o: [50] }], logo: "Sey.Active chữ ký" } },
        { noi: '(trợ lý vừa hỏi số 50 của logo nào, họ đáp) làm cả 2 đi', goi: { chon: [{ anh: null, o: [50] }], logos: ["Sey Active nhãn chữ nhật", "Sey.Active chữ ký"] } },
      ],
    },
  },
  {
    name: "phat_trien_mau",
    title: "Làm tiếp ảnh cách điệu đã gửi",
    description: `Họ chọn vài mẫu trên ảnh CÁCH ĐIỆU trợ lý đã gửi rồi xin THÊM ý tưởng từ chính các mẫu đó, hoặc chỉ nói "tiếp tục đi": hệ thống tự lấy logo và chất liệu của lượt đó, cho AI thiết kế xem ảnh từng mẫu rồi nghĩ ra các mẫu mới cùng họ với chúng. Tối đa ${MAX_SAMPLES} mẫu gốc một lần. Số mẫu tính theo lượt ảnh họ đang reply vào; không reply thì theo lượt gửi gần nhất.`,
    inputSchema: obj(
      {
        mau: intList(
          "Các số in trên ảnh cách điệu họ chọn làm gốc: số họ nói, hoặc số ở các ô họ KHOANH / đánh dấu trên ảnh họ gửi lại (đọc đúng số in ở góc ô). Họ không chỉ mẫu nào thì BỎ TRỐNG, hệ thống tự lấy: các mẫu trên đúng ảnh họ reply, không thì các mẫu họ đã khen, không có nữa thì làm thêm ý mới cho đúng logo và chất liệu đó. Không điền số chất liệu của lệnh cũ.",
        ),
        sua: bool(
          'true = họ GÓP Ý để CHỈNH đúng các mẫu đã có: "ruột rỗng quá, cho đặc lại", "mẫu 8 viền dày hơn", "mẫu 8 xem trên chất liệu số 12". Mỗi mẫu ra một mẫu đã sửa, phần không nhắc tới giữ nguyên; ghi_chu = đúng điều cần đổi. Bỏ trống khi họ xin thêm ý mới, hay chê cả lượt và muốn làm khác hẳn.',
        ),
        tranh: intList('Số các mẫu họ BẢO BỎ khi xin làm thêm ("bỏ mẫu 2 với 5, còn lại ok, ra thêm đi" thì điền [2, 5] và BỎ TRỐNG mau): ý mới sẽ tránh kiểu của chúng.'),
        so_kieu: int(`TỔNG số ý tưởng mới họ xin, 2 đến ${MAX_STYLES} ("thêm 20 ý tưởng từ 2 mẫu đó" thì điền 20, không nhân hay chia theo số mẫu gốc; "vài kiểu" là 4). Họ không nói số lượng thì BỎ TRỐNG: hệ thống làm bằng lượt trước. Gọi MỘT lần với đủ các mẫu gốc.`),
        chat_lieu: strList('Mã chất liệu, hoặc số ô trên catalog đúng như họ nói ("chất liệu số 12" thì điền "12"), CHỈ khi họ bảo làm trên chất liệu khác với mẫu gốc.'),
        thuong_hieu: str("Chỉ khi họ nói kèm tên thương hiệu."),
        phien: str("Mã P khi nói về ảnh của một phiên cũ."),
        cach: { ...CACH, description: `Chỉ điền khi họ muốn mẫu mới KHÁC kiểu mẫu gốc (bỏ trống = cùng kiểu). ${CACH.description}` },
        anh_mau: ANH_MAU,
        ghi_chu: str('Họ dặn thêm về kiểu dáng ("tối giản hơn", "giữ viền của mẫu 1").'),
      },
      [],
    ),
    annotations: CREATES,
    _meta: {
      nhom: "tao_anh",
      ton_luot: "Mỗi chất liệu một ảnh cho mỗi 4 mẫu mới.",
      can_anh: "Không cần ảnh mới; dùng số trên ảnh cách điệu trợ lý đã gửi. Họ gửi lại ảnh đó có khoanh số thì đọc số; họ gửi ảnh của nơi khác để theo thì anh_mau=true.",
      khi_dung: ['Lượt ảnh đang nói tới là ảnh CÁCH ĐIỆU và họ xin làm thêm từ mẫu đã chọn: "ưng mẫu 1 và 8, thêm 20 ý tưởng từ 2 mẫu đó đi", "làm thêm vài kiểu giống mẫu 3", "phát triển tiếp mẫu 5"', 'Vừa gửi xong ảnh cách điệu mà họ nói "tiếp tục đi", "làm tiếp đi", "tiếp đi", "thêm nữa đi" (có hay không reply, có hay không kèm ảnh): làm luôn, không hỏi lại mẫu nào hay bao nhiêu', 'Họ góp ý để chỉnh mẫu vừa gửi ("ruột rỗng quá, cho đặc lại", "viền dày hơn chút", "mẫu 8 sang chất liệu số 12 xem sao"): sua=true'],
      khong_dung: [
        'Họ HỎI đã xong chưa, tới đâu rồi: tien_do',
        'Đang có việc chờ xác nhận, hoặc trợ lý vừa nói còn việc chưa làm mà họ đáp "làm tiếp đi": là nói việc ấy',
        'Họ chỉ nói ưng / thích / chốt mẫu mà không xin làm thêm: luu_yeu_thich',
        "Họ xin cách điệu trên chất liệu hay logo KHÁC với lượt đã gửi mà không dựa vào mẫu nào: tao_thiet_ke, tao_thiet_ke_tu_catalog",
        "Các số là số chất liệu trên CATALOG: tao_thiet_ke_tu_catalog",
        "Họ muốn gắn mẫu đó lên sản phẩm: gan_logo_len_san_pham",
      ],
      vi_du: [
        { noi: "tôi ưng mẫu 1 và 8, thêm 20 ý tưởng từ 2 mẫu đó đi", goi: { mau: [1, 8], so_kieu: 20 } },
        { noi: "làm thêm 6 kiểu giống mẫu 3 nhưng tối giản hơn", goi: { mau: [3], so_kieu: 6, ghi_chu: "tối giản hơn" } },
        { noi: "(vừa gửi 20 mẫu) 1, 5, 8 tiếp tục đi", goi: { mau: [1, 5, 8] } },
        { noi: "(reply vào một ảnh cách điệu, hoặc nói trống không) tiếp tục đi", goi: {} },
        { noi: "(gửi lại ảnh cách điệu có khoanh ô số 3 và 7) tiếp tục đi", goi: { mau: [3, 7] } },
        { noi: "(gửi ảnh mẫu của nơi khác) tiếp tục theo mẫu này đi", goi: { anh_mau: true } },
        { noi: "(reply vào một ảnh cách điệu) ruột rỗng quá, cho đặc lại", goi: { sua: true, ghi_chu: "phần ruột bên trong đặc hơn, bớt chỗ rỗng" } },
        { noi: "mẫu 8 làm sang chất liệu số 12 xem sao", goi: { mau: [8], sua: true, chat_lieu: ["12"] } },
        { noi: "bỏ mẫu 2 với 5, mấy mẫu còn lại ok, ra thêm đi", goi: { tranh: [2, 5] } },
      ],
    },
  },
  {
    name: "tao_thiet_ke",
    title: "Thiết kế với chất liệu nêu bằng mã",
    description: `Thiết kế cho một logo ĐÃ CÓ trong hệ thống với các chất liệu người ra lệnh nêu rõ bằng MÃ, không cần qua catalog. ${DESIGN_MODES}`,
    inputSchema: obj(
      {
        logo: str("Mã L hoặc tên thương hiệu. Nhóm có thư mục khách chỉ một logo: bỏ trống được."),
        chat_lieu: strList('Mã chất liệu của xưởng đúng như họ viết ("LW102", "ZY-12").'),
        mau: strList("Mã M của mẫu Pinterest làm phong cách (chỉ khi đặt lên sản phẩm và mã có trong MÃ ĐÃ BIẾT)."),
        san_pham: SAN_PHAM,
        y_tuong: Y_TUONG,
        so_kieu: SO_KIEU,
        cach: CACH,
        anh_mau: ANH_MAU,
        so_phuong_an: int("Đặt lên sản phẩm: số ảnh cho mỗi chất liệu, mặc định 1."),
        ghi_chu: GHI_CHU_THIET_KE,
      },
      ["chat_lieu"],
    ),
    annotations: CREATES,
    _meta: {
      nhom: "tao_anh",
      ton_luot: "Cách điệu: mỗi chất liệu một ảnh cho mỗi 4 kiểu. Đặt lên sản phẩm: số chất liệu x so_phuong_an.",
      can_anh: "Logo phải đã có trong hệ thống. Ảnh trong cuộc chat chỉ dùng làm ảnh mẫu phong cách, khi anh_mau = true.",
      khi_dung: ['Họ nêu MÃ chất liệu: "thiết kế logo Gió với chất liệu LW102 và ZY-12", "cách điệu logo này trên LW102"', THEO_ANH_MAU],
      khong_dung: ["Họ chọn theo SỐ trên catalog: tao_thiet_ke_tu_catalog", "Họ không nêu chất liệu nào mà bảo làm theo mẫu khách từng ưng: tao_theo_lich_su", "Logo chưa có trong hệ thống (mới gửi ảnh): tao_catalog trước"],
      vi_du: [
        { noi: "thiết kế logo Gió với chất liệu LW102", goi: { logo: "Gió", chat_lieu: ["LW102"] } },
        { noi: "(gửi ảnh mẫu các nhãn hình khiên) cách điệu logo Gió trên LW102 theo phong cách ảnh này, 8 mẫu", goi: { logo: "Gió", chat_lieu: ["LW102"], so_kieu: 8, cach: "tam_nen", anh_mau: true } },
        { noi: "làm móc khóa logo Gió bằng ZY-12, 2 phương án", goi: { logo: "Gió", chat_lieu: ["ZY-12"], san_pham: "móc khóa", so_phuong_an: 2 } },
      ],
    },
  },
  {
    name: "tao_theo_lich_su",
    title: "Làm theo các mẫu khách từng ưng",
    description:
      "Tạo ảnh thiết kế cho một khách ĐÃ CÓ lịch sử: hệ thống tự xem khách từng chọn chất liệu nào, từng chốt báo giá nào, thư mục Yêu thích có gì, rồi thiết kế đúng các chất liệu đó. Khách chưa có lịch sử thì hệ thống báo lại, không tự bịa.",
    inputSchema: obj({
      khach: str("Mã K hoặc tên khách / thương hiệu. Nhóm có thư mục khách: bỏ trống."),
      logo: str("Mã L hoặc tên thương hiệu khi khách có nhiều logo."),
      san_pham: str("Loại sản phẩm (móc khóa, tem nhãn, bảng tên). Bỏ trống = loại của lần trước."),
      so_phuong_an: int("Số ảnh cho mỗi chất liệu, mặc định 1."),
      ghi_chu: str("Dặn thêm về kiểu dáng."),
    }),
    annotations: CREATES,
    _meta: {
      nhom: "tao_anh",
      ton_luot: "Tối đa 4 chất liệu x so_phuong_an.",
      can_anh: "Không dùng ảnh trong cuộc chat.",
      khi_dung: ['"Tạo ảnh cho khách Minh theo mẫu khách từng ưng", "làm lại mẫu cũ cho khách này", "làm thêm vài mẫu như lần trước"', "Họ muốn ảnh mới cho khách cũ mà KHÔNG nêu chất liệu, không chọn số, không gửi ảnh mẫu"],
      khong_dung: ["Họ muốn GỬI LẠI ảnh cũ đã làm (không tạo mới): gui_lai_anh", "Khách mới hoặc logo mới vừa gửi ảnh: tao_catalog", "Họ nêu mã chất liệu: tao_thiet_ke"],
      vi_du: [
        { noi: "tạo ảnh cho khách Minh theo mẫu khách từng ưng", goi: { khach: "Minh" } },
        { noi: "làm thêm bảng tên như lần trước, 2 phương án", goi: { san_pham: "bảng tên", so_phuong_an: 2 } },
      ],
    },
  },
  {
    name: "tao_logo_theo_mau",
    title: "Làm logo theo ảnh mẫu tham chiếu",
    description:
      "Vẽ logo của khách thành một TẤM LOGO THÀNH PHẨM đúng kiểu của một ẢNH MẪU tham chiếu (ảnh chụp tấm logo, nhãn, bảng hiệu của nơi khác mà khách thích kiểu làm). Mặc định là LÀM THEO THIẾT KẾ của mẫu: lấy loại tấm, chất liệu của mẫu VÀ sắp xếp lại logo theo bố cục của mẫu (tên nằm chỗ tên của mẫu, biểu tượng nằm chỗ biểu tượng của mẫu, giữ sọc, chấm, đường kẻ của mẫu), chữ trong logo viết theo KIỂU CHỮ của mẫu, chỉ giữ nội dung chữ và biểu tượng, vẫn nhận ra thương hiệu. Thương hiệu đã đánh dấu LOGO GỐC (ghi trong hồ sơ thư mục khách) mà họ chỉ nêu tên thương hiệu thì hệ thống lấy logo gốc: gọi luôn, KHÔNG hỏi họ chọn biến thể; chỉ khi họ chỉ đích danh một biến thể mới dùng biến thể đó. Hệ thống tự lấy ảnh trong cuộc chat: logo ĐÃ CÓ thì Ảnh 1 là mẫu; logo MỚI thì cần hai ảnh, mặc định ảnh gửi SAU CÙNG (Ảnh 1) là logo và ảnh gửi trước (Ảnh 2) là mẫu. Thiếu ảnh hoặc thiếu tên thì hệ thống giữ phần đã có và tự hỏi phần còn thiếu. Ca hay gặp: họ gửi MỘT LƯỢT HAI ẢNH (một ảnh logo, một ảnh mẫu) rồi nhắn một câu ngắn; đó là logo MỚI làm theo mẫu, cả hai ảnh đều phải được dùng.",
    inputSchema: obj({
      logo: str(
        "Logo ĐÃ CÓ: mã L hoặc tên thương hiệu, CHỈ điền khi chính người ra lệnh nêu tên hay mã đó trong lời họ; khi đó Ảnh 1 là ảnh mẫu. Thương hiệu đã đánh dấu LOGO GỐC thì điền đúng tên thương hiệu họ nói, không tự chọn hộ một biến thể. Logo cần làm là một trong các ảnh vừa gửi: BỎ TRỐNG, kể cả khi thư mục khách đã có logo khác hoặc trợ lý vừa làm một logo khác trong nhóm.",
      ),
      khach: str("Tên khách của logo mới. Trong nhóm: bỏ trống."),
      thuong_hieu: str("Tên thương hiệu của logo mới, chỉ điền khi họ nói rõ hoặc tên viết rõ trên ảnh logo."),
      chat_lieu: strList("Mã chất liệu của xưởng nếu họ nêu. Bỏ trống = chất liệu theo mẫu."),
      mau_sac: { type: "string", enum: ["theo_mau", "theo_logo"], description: 'Màu lấy theo ảnh mẫu ("theo_mau", mặc định) hay giữ màu của logo ("theo_logo", khi họ nói giữ màu logo).' },
      so_phuong_an: int("Số phương án, mặc định 1."),
      ghi_chu: str("Dặn thêm."),
      mau_gui_sau: bool(
        'Logo mới với HAI ảnh: bạn NHÌN hai ảnh rồi điền cho đúng. Ảnh 1 (mới nhất) là LOGO, Ảnh 2 là MẪU → false. Ảnh 1 là MẪU, Ảnh 2 là LOGO → true. Cách nhận: LOGO thường là bản vẽ phẳng (tệp thiết kế, nền trơn, nét sạch); MẪU là ảnh CHỤP một tấm thành phẩm (nhãn, tem, huy hiệu, bảng hiệu) mang hình của nơi khác. Cả hai đều là ảnh chụp thì theo lời họ: "làm A giống / tương tự / theo kiểu B" thì B là mẫu; "hình 1", "hình 2" là thứ tự HỌ gửi, ghi ở nhãn từng ảnh. Điền rõ true hoặc false thì hệ thống làm luôn; bỏ trống khi không phân biệt được (hệ thống sẽ gửi lại ảnh để họ kiểm).',
      ),
      mo_ta_mau: str(
        "Tả TẤM MẪU bạn nhìn thấy trong ảnh mẫu, để AI tạo ảnh không nhìn nhầm khi ảnh chụp nhỏ, mờ hoặc lẫn vật khác. Ba ý, theo thứ tự: (1) cái tấm: loại tấm và chất liệu (nhựa dẻo, kim loại, da, vải dệt, thêu...), bề mặt (vân carbon, nhám, bóng), màu nền, hình được làm bằng cách nào và màu gì (in, ép nổi, khắc), hình dáng, góc, viền; (2) BỐ CỤC: tên thương hiệu nằm đâu, biểu tượng nằm đâu và to nhỏ ra sao, có họa tiết gì ở đâu (sọc, chấm bi, đường kẻ, dòng chữ nhỏ), KIỂU CHỮ của tên (in đậm không chân, viết tay, chữ giãn cách...); (3) những thứ trong ảnh KHÔNG thuộc tấm mẫu (miếng lót, tờ giấy, mặt bàn, tay người). Không chép tên hay chữ của hãng trên mẫu. Tối đa 500 ký tự. Không nhìn rõ thì bỏ trống, đừng đoán.",
      ),
      giu_nguyen_logo: bool(
        'true CHỈ khi họ dặn giữ nguyên logo, không đổi bố cục hay phông chữ của logo ("giữ nguyên logo", "chỉ đổi chất liệu thôi", "logo để y như cũ", "giữ đúng font chữ"): khi đó chỉ lấy loại tấm và chất liệu của mẫu, logo in nguyên vẹn. Bỏ trống = làm theo thiết kế của mẫu (sắp xếp lại logo theo bố cục và kiểu chữ của mẫu).',
      ),
      logo_moi: bool(
        'true CHỈ khi ảnh logo họ vừa gửi chính là logo cần dùng ("logo này", "logo mới", "lấy ảnh này làm logo"): hệ thống lấy đúng ảnh đó, không thay bằng logo gốc đã lưu. Bỏ trống khi họ chỉ nêu tên thương hiệu.',
      ),
    }),
    annotations: CREATES,
    _meta: {
      nhom: "tao_anh",
      ton_luot: "Không nêu chất liệu: so_phuong_an ảnh. Có chất liệu: số chất liệu x so_phuong_an.",
      can_anh: "Logo đã có: MỘT ảnh mẫu (Ảnh 1). Logo mới: HAI ảnh (Ảnh 1 và Ảnh 2), một logo và một mẫu.",
      khi_dung: ['"Làm logo này giống mẫu này", "làm logo Gió theo mẫu khách gửi", "làm theo mẫu tham chiếu", "khách thích kiểu như ảnh này, làm cho logo của họ"'],
      khong_dung: [
        "Chỉ có ảnh chụp nhãn / logo thành phẩm của CHÍNH khách này (không có logo nào khác để đem làm theo kiểu đó) và họ muốn làm chất liệu, tạo lại, làm lại logo trong ảnh: tao_catalog_tu_anh_chup",
        '"Theo mẫu khách từng ưng", "như lần trước" (không có ảnh mẫu nào): tao_theo_lich_su',
        "Ảnh kia là ảnh SẢN PHẨM (áo, túi) để gắn logo lên: gan_logo_len_san_pham",
        "Họ xin CÁCH ĐIỆU hay NHIỀU Ý TƯỞNG theo phong cách ảnh mẫu trên một chất liệu của xưởng (nêu số trên catalog, nêu mã, hoặc vừa cách điệu xong): tao_thiet_ke_tu_catalog hoặc tao_thiet_ke với anh_mau = true. Lệnh này chỉ dựng MỘT kiểu, đúng như tấm trong ảnh mẫu",
        '"Mẫu 3", "mẫu số 5" là số in trên ảnh trợ lý đã gửi, không phải ảnh mẫu tham chiếu',
      ],
      vi_du: [
        { noi: "(gửi ảnh mẫu) làm logo Gió theo mẫu này", goi: { logo: "Gió" } },
        { noi: "(gửi ảnh mẫu trước, ảnh logo sau) làm logo này theo mẫu trên, giữ màu logo", goi: { mau_sac: "theo_logo", mau_gui_sau: false } },
        {
          noi: "(gửi một lượt hai ảnh: Ảnh 2 là ảnh chụp một cái nhãn dán trên tường, Ảnh 1 là bản vẽ logo nền xám) giúp tôi làm tương tự logo hình 1 với hình 2",
          goi: {
            mau_gui_sau: false,
            mo_ta_mau:
              "Nhãn nhựa dẻo ép nổi, bề mặt vân carbon trắng bạc hơi bóng, hình in màu đen, chữ nhật đứng bo tròn bốn góc, viền nổi mảnh. Bố cục: tên thương hiệu chữ đậm ở góc trên trái, ba sọc dọc ở góc trên phải, hai dòng chữ nhỏ dưới tên, biểu tượng lớn ở nửa dưới bên phải nằm trên mảng chấm bi mờ dần. Miếng lót vuông sờn mép phía sau, tờ giấy trắng và bức tường không thuộc tấm mẫu.",
          },
        },
        { noi: "(gửi ảnh mẫu) làm logo Gió theo mẫu này nhưng giữ nguyên logo, chỉ lấy chất liệu thôi", goi: { logo: "Gió", giu_nguyen_logo: true } },
      ],
    },
  },
  {
    name: "gan_logo_len_san_pham",
    title: "Gắn logo lên sản phẩm",
    description:
      "Cho khách thấy logo nằm trên một SẢN PHẨM thật (áo, túi, mũ, hộp...). HÌNH ĐEM GẮN là một trong bốn: (a) mẫu cách điệu / ảnh thiết kế theo SỐ in trên lượt ảnh trợ lý gửi gần nhất (mau_so); (b) ảnh logo đã làm bằng tao_logo_theo_mau (anh, phien); (c) LOGO GỐC của một thương hiệu (logo); (d) chính ẢNH HỌ VỪA GỬI khi ảnh đó là logo / nhãn / hình in (hinh_gui). SẢN PHẨM là ảnh sản phẩm họ gửi kèm lệnh, ảnh họ reply, hoặc ảnh họ gửi trong 10 phút trước lệnh; không có ảnh sản phẩm thì hệ thống TỰ VẼ sản phẩm theo lời tả (san_pham) ngay trong ảnh gắn, không tốn thêm lượt. Ảnh cũ hơn trong cuộc chat hệ thống không tự lấy làm sản phẩm.",
    inputSchema: obj({
      anh: intList('(b) Số "Ảnh N" của lượt logo theo mẫu ("ảnh 2" → [2]); bỏ trống = mọi ảnh của lượt đó.'),
      mau_so: intList('(a) Số MẪU in trên ảnh cách điệu / thiết kế trợ lý vừa gửi ("mẫu 3", "mẫu số 2 và 5" → [3] / [2,5]).'),
      mau: strList("Mã M của mẫu Pinterest dùng làm sản phẩm (chỉ khi mã có trong MÃ ĐÃ BIẾT)."),
      phien: str("(b) Mã P của một lượt logo theo mẫu cũ; bỏ trống = lượt gần nhất."),
      logo: str('(c) Mã L hoặc tên thương hiệu, khi họ nói "logo gốc" hoặc nêu tên thương hiệu.'),
      hinh_gui: bool("(d) true khi ảnh họ vừa gửi (hoặc reply) CHÍNH LÀ hình cần gắn: bạn nhìn thấy ảnh đó là logo, nhãn, huy hiệu, hình in. Có cả ảnh logo lẫn ảnh sản phẩm vừa gửi: cũng true (hệ thống dùng vai ảnh bạn ghi ở phan_tich.anh)."),
      san_pham: str('Tên hoặc mô tả sản phẩm đúng lời họ ("áo khoác gió", "áo thun trắng cổ tròn").'),
      vi_tri: str('Chỗ gắn đúng lời họ ("ngực trái", "tay áo", "góc trên bên phải, nhỏ").'),
      tu_tao: bool('true CHỈ khi họ nói rõ muốn trợ lý TỰ TẠO / TỰ VẼ sản phẩm ("tự tạo ảnh áo thun trắng rồi gắn") hoặc không có ảnh sản phẩm nào và họ tả sản phẩm bằng lời. Có ảnh sản phẩm vừa gửi thì KHÔNG bật.'),
      ghi_chu: str("Dặn thêm."),
    }),
    annotations: CREATES,
    _meta: {
      nhom: "tao_anh",
      ton_luot: "Số hình đem gắn x số sản phẩm (thường 1 ảnh). Tự vẽ sản phẩm không tốn thêm lượt.",
      can_anh: "Xét Ảnh 1 và Ảnh 2, chỉ các ảnh được reply, gửi kèm lệnh, hoặc gửi trong 10 phút gần đây. Mỗi ảnh là HÌNH CẦN GẮN hoặc SẢN PHẨM: ghi đúng vai từng ảnh vào phan_tich.anh.",
      khi_dung: [
        '"Gắn logo lên áo này", "ghép logo vào sản phẩm này", "gắn mẫu 3 lên áo này", "gắn logo gốc Gió lên túi này"',
        '"Xem hình logo này gắn trên tay áo khoác gió", "xem logo trên gắn lên tay áo phao như ảnh" (gửi một hoặc hai ảnh)',
        '"Tự tạo ảnh áo thun trắng rồi gắn logo Gió lên ngực trái"',
      ],
      khong_dung: [
        "Họ muốn xem logo trên các CHẤT LIỆU (da, mica, kim loại), không phải trên sản phẩm: tao_catalog",
        "Ảnh kia là mẫu tham chiếu để làm logo THEO KIỂU đó: tao_logo_theo_mau",
        "Không biết gắn hình nào (chưa có lượt ảnh nào, không nêu logo, không gửi ảnh logo) và nhóm không có thư mục khách: hoi_lai",
      ],
      vi_du: [
        { noi: "(gửi ảnh áo) gắn mẫu 3 lên áo này, ngực trái", goi: { mau_so: [3], vi_tri: "ngực trái" } },
        { noi: "(gửi ảnh logo) xem hình logo này gắn trên tay áo khoác gió", goi: { hinh_gui: true, san_pham: "áo khoác gió", vi_tri: "tay áo" } },
        { noi: "(gửi ảnh logo và ảnh áo phao) xem logo trên gắn lên tay áo phao như ảnh", goi: { hinh_gui: true, san_pham: "áo phao", vi_tri: "tay áo" } },
        { noi: "tự tạo ảnh túi vải bố rồi gắn logo gốc Gió lên", goi: { logo: "Gió", tu_tao: true, san_pham: "túi vải bố" } },
      ],
    },
  },
  {
    name: "sua_thuong_hieu",
    title: "Sửa tên thương hiệu trợ lý đọc sai",
    description:
      "Sửa tên THƯƠNG HIỆU của logo mà trợ lý vừa lưu từ ảnh trong cuộc chat này (khi làm catalog, hoặc bằng luu_logo), khi người ra lệnh nói trợ lý đọc hay đặt SAI tên. Không tạo lại ảnh, không tốn lượt: ảnh đang làm mang tên mới, ảnh đã xong được vẽ lại nhãn.",
    inputSchema: obj({ ten_moi: str("Tên đúng họ nói."), logo: str("CHỈ điền khi trợ lý vừa lưu NHIỀU logo một lúc: tên HIỆN TẠI của logo cần sửa, chép đúng như trợ lý đã báo. Chỉ có một logo thì bỏ trống.") }, ["ten_moi"]),
    annotations: WRITES,
    _meta: {
      nhom: "sau_tao_anh",
      ton_luot: "Không tốn lượt.",
      can_anh: "Không dùng ảnh.",
      khi_dung: [
        'Họ trả lời vào tin "Em đọc tên thương hiệu từ ảnh... là ..." của trợ lý: "tên đúng là X", "thương hiệu là X", "sửa lại thành X"',
        'Trợ lý vừa báo đã lưu vài logo và họ muốn đổi tên một logo trong đó ("logo 75 đặt tên là Gió Sport ngang"): logo = tên hiện tại của logo đó, ten_moi = tên mới',
      ],
      khong_dung: [
        "Họ muốn làm cho một logo hay khách KHÁC: ra lệnh tạo ảnh tương ứng",
        'Trợ lý vừa HỎI "logo này của thương hiệu nào" (chưa lưu logo, chưa làm gì) và họ trả lời tên: đó là phần còn thiếu của lệnh đang dở, gọi lại chính lệnh tạo ảnh đó kèm thuong_hieu',
      ],
      vi_du: [
        { noi: "tên đúng là Gió Coffee", goi: { ten_moi: "Gió Coffee" } },
        { noi: '(trợ lý vừa báo đã lưu "Gió Sport 71" và "Gió Sport 75") logo 75 đổi tên thành Gió Sport ngang', goi: { ten_moi: "Gió Sport ngang", logo: "Gió Sport 75" } },
      ],
    },
  },
  {
    name: "luu_yeu_thich",
    title: "Lưu mẫu khách ưng vào thư mục Yêu thích",
    description:
      "Lưu (hoặc bỏ) mẫu khách ƯNG vào thư mục Yêu thích của khách, theo SỐ IN TRÊN ẢNH của lượt ảnh trợ lý gửi gần nhất: ảnh cách điệu thì lưu mẫu cách điệu, catalog thì lưu chất liệu, ảnh thiết kế thì lưu cả ảnh. Không tạo ảnh mới. Lần sau tao_theo_lich_su ưu tiên các mẫu này.",
    inputSchema: obj({
      mau: intList('Các số in trên ảnh họ nói. Bỏ trống khi họ nói "mẫu này" mà không nêu số.'),
      chat_lieu: strList("Lưu thẳng chất liệu theo mã, không qua số."),
      thuong_hieu: str("Chỉ khi họ nói kèm tên thương hiệu."),
      phien: str("Mã P khi nói về ảnh của một phiên cũ thay cho lượt gần nhất."),
      khach: str("Tên khách; trong nhóm bỏ trống."),
      bo: bool("true = BỎ khỏi Yêu thích."),
    }),
    annotations: WRITES,
    _meta: {
      nhom: "sau_tao_anh",
      ton_luot: "Không tốn lượt.",
      can_anh: "Không dùng ảnh trong cuộc chat; dùng số trên lượt ảnh trợ lý đã gửi.",
      khi_dung: ['Lượt ảnh gần nhất là ảnh CÁCH ĐIỆU hoặc THIẾT KẾ và họ nói "thích mẫu 3", "khách ưng số 2 và 5", "chốt mẫu này"', 'Họ nói rõ "lưu yêu thích", "thêm vào yêu thích", "bỏ mẫu 4 khỏi yêu thích"'],
      khong_dung: [
        'Lượt ảnh gần nhất là CATALOG và họ chỉ nhắn số / nói ưng số nào mà không nói "yêu thích", "lưu lại": đó là chọn chất liệu để thiết kế (tao_thiet_ke_tu_catalog)',
        'Họ nhờ lưu LOGO nằm trong ảnh HỌ gửi ("lưu lại logo này", "lưu logo mẫu của khách"): luu_logo. Thư mục Yêu thích chỉ nhận mẫu trong lượt ảnh trợ lý đã làm',
        "Họ muốn XEM thư mục Yêu thích: chuyen_tro_ly",
        "Họ xin làm THÊM ý tưởng từ các mẫu ưng đó: phat_trien_mau",
      ],
      vi_du: [
        { noi: "khách ưng mẫu 2 và 5", goi: { mau: [2, 5] } },
        { noi: "bỏ mẫu 4 khỏi yêu thích", goi: { mau: [4], bo: true } },
      ],
    },
  },
  {
    name: "gui_lai_anh",
    title: "Gửi lại ảnh đã làm của một phiên cũ",
    description: "Gửi lại vào cuộc chat các ảnh ĐÃ XONG của một phiên cũ. Không tạo mới, không tốn lượt.",
    inputSchema: obj({ phien: str("Mã P của phiên, CHỈ lấy từ MÃ ĐÃ BIẾT trong bối cảnh, chép nguyên văn.") }, ["phien"]),
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true },
    _meta: {
      nhom: "sau_tao_anh",
      ton_luot: "Không tốn lượt.",
      can_anh: "Không dùng ảnh.",
      khi_dung: ['"Gửi lại mẫu lần trước", "gửi lại ảnh catalog hôm qua" khi mã P của phiên đó ĐÃ có trong MÃ ĐÃ BIẾT'],
      khong_dung: ["Chưa có mã P nào phù hợp trong MÃ ĐÃ BIẾT: chuyen_tro_ly (trợ lý tra lịch sử để lấy mã rồi gửi)", "Họ muốn ảnh MỚI theo kiểu cũ: tao_theo_lich_su"],
      vi_du: [{ noi: "gửi lại ảnh phiên đó giúp em", goi: { phien: "P3" } }],
    },
  },
  {
    name: "xac_nhan",
    title: "Đồng ý việc đang chờ xác nhận",
    description: "Người ra lệnh ĐỒNG Ý việc đang chờ xác nhận (dòng ĐANG CHỜ XÁC NHẬN trong bối cảnh): hệ thống chạy đúng việc đó, với đúng tham số đã chốt lúc hỏi.",
    inputSchema: obj({}),
    annotations: CREATES,
    _meta: {
      nhom: "tao_anh",
      ton_luot: "Bằng số lượt của việc đang chờ.",
      can_anh: "Không dùng ảnh.",
      khi_dung: ['Đang có việc chờ xác nhận và họ đồng ý bằng lời dài hơn một chữ "ok": "ừ em làm đi", "được, làm luôn nhé"'],
      khong_dung: ["Không có việc nào đang chờ xác nhận", "Họ đồng ý NHƯNG muốn đổi gì đó: gọi lại lệnh tạo ảnh với tham số mới, không xac_nhan", "Lời của họ không rõ là đồng ý: hoi_lai"],
      vi_du: [{ noi: "ừ em làm luôn đi", goi: {} }],
    },
  },
  {
    name: "huy",
    title: "Thôi không làm nữa",
    description: "Người ra lệnh bảo thôi, dừng, khỏi làm nữa: bỏ việc đang chờ xác nhận nếu có, không thì hệ thống tự trả lời đúng tình hình. Không tốn lượt.",
    inputSchema: obj({}),
    annotations: WRITES,
    _meta: {
      nhom: "sau_tao_anh",
      ton_luot: "Không tốn lượt.",
      can_anh: "Không dùng ảnh.",
      khi_dung: ['Họ bảo thôi: "thôi khỏi", "để sau", "đừng làm nữa", "khỏi làm nữa nhé", dù có hay không có việc đang chờ xác nhận, kể cả khi muốn dừng một việc đang chạy'],
      khong_dung: ['"Thôi" chỉ là tiếng đệm trong một yêu cầu khác ("thôi làm số 5 đi", "bỏ chữ, giữ hình thôi")'],
      vi_du: [{ noi: "thôi để sau em ạ", goi: {} }],
    },
  },
  {
    name: "hoi_lai",
    title: "Hỏi lại người ra lệnh một câu",
    description:
      "Đây là yêu cầu tạo ảnh nhưng CHƯA ĐỦ để làm đúng: thiếu thông tin mà cả hội thoại, ảnh lẫn hệ thống đều không tự suy ra được, hoặc lời của họ có hai cách hiểu cho ra kết quả khác nhau, hoặc ảnh hệ thống sẽ lấy không phải ảnh họ đang nói tới. Trợ lý gửi đúng câu hỏi này vào nhóm rồi chờ; chưa tốn lượt nào.",
    inputSchema: obj({ cau_hoi: str('MỘT câu hỏi ngắn bằng tiếng Việt, xưng "em", gọi "anh/chị", nói rõ em đang hiểu thế nào và cần họ cho biết điều gì (hoặc cần họ gửi / reply ảnh nào). Không markdown, không emoji, không nhắc khách khác, không lộ mã nội bộ.') }, ["cau_hoi"]),
    annotations: CONTROL,
    _meta: {
      nhom: "dieu_khien",
      ton_luot: "Không tốn lượt.",
      can_anh: "Không dùng ảnh.",
      khi_dung: [
        "Không rõ họ muốn việc nào trong hai việc cho kết quả khác nhau (catalog chất liệu hay gắn lên sản phẩm; làm theo mẫu hay thiết kế mới)",
        "Lệnh cần ảnh mà Ảnh 1 không phải ảnh họ đang nói tới, hoặc không có ảnh nào đính kèm",
        'Họ nói "mẫu 3" nhưng không có lượt ảnh nào để đối chiếu số',
      ],
      khong_dung: [
        "Điều còn thiếu là thứ hệ thống tự lo: tên khách trong nhóm có thư mục khách, tên thương hiệu của logo mới (hệ thống tự đọc từ ảnh và tin nhắn, đọc không ra tự hỏi), logo nào khi thư mục chỉ có một logo, số phương án, loại chất liệu khi làm catalog",
        "Đã đủ để làm đúng: đừng hỏi cho chắc, cứ gọi lệnh (hệ thống báo lại việc đã nhận, họ sửa được)",
      ],
      vi_du: [{ noi: "(ảnh mới nhất là ảnh áo) làm catalog cho logo này", goi: { cau_hoi: "Dạ, ảnh mới nhất em nhận được là ảnh chiếc áo, chưa phải ảnh logo. Anh/chị bấm trả lời vào đúng ảnh logo rồi tag em, hoặc gửi lại ảnh logo giúp em ạ." } }],
    },
  },
  {
    name: "bao_khong_lam_duoc",
    title: "Nói thật là hệ thống chưa làm được việc này",
    description:
      "Họ nhờ một việc về ảnh mà KHÔNG mục nào trong bản khai làm được (ví dụ: tạo video hay ảnh động, sửa một ảnh chụp bất kỳ như xóa nền / làm nét / đổi màu, vẽ một logo hoàn toàn mới từ ý tưởng khi chưa có logo). Trợ lý nói thật, kèm việc gần nhất hệ thống làm được để họ chọn. Không cố ép yêu cầu vào một lệnh không đúng.",
    inputSchema: obj(
      { tra_loi: str('Câu trả lời ngắn bằng tiếng Việt, xưng "em", gọi "anh/chị": nói rõ việc đó em chưa làm được, rồi nêu MỘT hoặc HAI việc gần nhất em làm được. Không markdown, không emoji, không hứa điều hệ thống không có.') },
      ["tra_loi"],
    ),
    annotations: CONTROL,
    _meta: {
      nhom: "dieu_khien",
      ton_luot: "Không tốn lượt.",
      can_anh: "Không dùng ảnh.",
      khi_dung: ["Việc về ảnh nằm ngoài mọi mục của bản khai"],
      khong_dung: ["Việc không liên quan tới ảnh (hỏi giá, tra khách, kiến thức): chuyen_tro_ly", "Việc có trong bản khai nhưng người ra lệnh có thể không đủ quyền hay hết hạn mức: cứ gọi lệnh, hệ thống tự kiểm và tự trả lời đúng lý do"],
      vi_du: [{ noi: "làm video quay 360 độ cho logo này", goi: { tra_loi: "Dạ, em chưa làm được video ạ. Em làm được ảnh: catalog logo trên các chất liệu, hoặc gắn logo lên ảnh sản phẩm anh/chị gửi." } }],
    },
  },
  {
    name: "chuyen_tro_ly",
    title: "Không phải yêu cầu tạo ảnh: giao cho trợ lý thường",
    description:
      "Lệnh này KHÔNG phải yêu cầu tạo ảnh, hoặc cần TRA CỨU trước rồi mới làm được: giao lại cho trợ lý thường của hệ thống, vốn làm được các việc khác (xem danh sách việc khác trong lời dặn). Bạn không trả lời thay.",
    inputSchema: obj({ ly_do: str("Một câu: lệnh này thuộc việc gì.") }, ["ly_do"]),
    annotations: CONTROL,
    _meta: {
      nhom: "dieu_khien",
      ton_luot: "Không tốn lượt.",
      can_anh: "Không dùng ảnh.",
      khi_dung: [
        "Hỏi giá, báo giá, lưu báo giá; tra khách, xem lịch sử, xem thư mục Yêu thích; hỏi tiến độ, hỏi hạn mức; hỏi về một chất liệu; hỏi kiến thức kỹ thuật; kịch bản chăm sóc nhóm; gửi mẫu Pinterest; chào hỏi, cảm ơn",
        "Cần tra lịch sử để lấy mã phiên trước khi gửi lại ảnh cũ",
      ],
      khong_dung: [
        "Có ẢNH đính kèm và họ hỏi mẫu / logo trong ảnh đã có, đã làm, có catalog chưa: tim_logo_giong. Trợ lý thường không nhìn được ảnh nên không trả lời được câu này",
        "Bất kỳ yêu cầu nào muốn có ảnh mới: chọn một lệnh tạo ảnh, hoi_lai, hoặc bao_khong_lam_duoc",
        "Họ trả lời câu trợ lý vừa hỏi cho một lệnh tạo ảnh đang dở (tên thương hiệu, loại sản phẩm, chọn logo nào): ghép câu trả lời với lệnh trước trong mạch việc rồi gọi lại lệnh đó đủ tham số",
      ],
      vi_du: [
        { noi: "ảnh xong chưa em", goi: { ly_do: "Hỏi tiến độ." } },
        { noi: "báo giá mẫu 3 rộng 5cm 1000 cái", goi: { ly_do: "Hỏi giá." } },
      ],
    },
  },
] as const;

/** Tên ba lối ra của bước phân tích: không có lệnh thật tương ứng ở tools.ts. */
export const CONTROL_TOOLS = { ask: "hoi_lai", cannot: "bao_khong_lam_duoc", pass: "chuyen_tro_ly" } as const;
const CONTROL_NAMES: ReadonlySet<string> = new Set(Object.values(CONTROL_TOOLS));
export const isControlTool = (name: string) => CONTROL_NAMES.has(name);

/** Việc KHÁC của hệ thống (không tạo ảnh): để bước phân tích biết lệnh nào nên giao lại cho trợ lý thường. */
export const OTHER_ABILITIES: readonly string[] = [
  "Tra khách, xem lịch sử làm việc và thư mục Yêu thích của khách",
  "Hỏi tiến độ các ảnh đang tạo, hỏi còn bao nhiêu lượt tạo ảnh",
  "Tính giá, báo giá theo kích thước và số lượng, lưu báo giá",
  "Xem thông tin một chất liệu theo mã (độ dày, màu, khổ, ảnh chất liệu)",
  "Trả lời câu hỏi kỹ thuật và chính sách của xưởng",
  "Tra lịch sử rồi gửi lại ảnh của phiên cũ, gửi ảnh các mẫu Pinterest khách đã thích",
  "Ghi nhớ điều họ nhờ nhớ, tìm lại và trả lời chuyện đã nói trong nhóm trước đây",
];

/**
 * Các mục của bản khai đưa cho bước phân tích trong một lượt: ba lối ra luôn có; lệnh thật chỉ khi người ra lệnh, bot và nơi
 * nhắn được dùng lệnh đó (`allowed` = tên các lệnh của toolSpecsFor). Thứ tự giữ nguyên như bản khai, để phần đầu của yêu cầu gửi
 * Anthropic giống nhau giữa các lượt (lưu đệm được).
 */
export function manifestFor(allowed: ReadonlySet<string>): McpTool[] {
  return IMAGE_MANIFEST.filter((t) => isControlTool(t.name) || allowed.has(t.name));
}

/** Một dòng của mục "Dùng khi" / "Không dùng khi" / "Ví dụ" khi dựng lời mô tả cho AI. */
const bullets = (items: readonly string[]) => items.map((i) => `  - ${i}`).join("\n");

/**
 * Lời mô tả đầy đủ của một mục cho AI đọc: Anthropic chỉ nhận name, description, input_schema, nên phần _meta của bản khai được
 * viết thành chữ trong description.
 */
export function describeTool(t: McpTool): string {
  const m = t._meta;
  return [
    `${t.title}. ${t.description}`,
    `Tốn lượt: ${m.ton_luot}`,
    `Ảnh: ${m.can_anh}`,
    `Dùng khi:\n${bullets(m.khi_dung)}`,
    `KHÔNG dùng khi:\n${bullets(m.khong_dung)}`,
    `Ví dụ (lời nói → tham số, chưa kể phan_tich):\n${bullets(m.vi_du.map((v) => `"${v.noi}" → ${JSON.stringify(v.goi)}`))}`,
  ].join("\n");
}

/** Vai của một ảnh đính kèm, do bước phân tích NHÌN ảnh rồi ghi lại. */
export const IMAGE_KINDS = ["LOGO", "SAN_PHAM", "MAU_THAM_CHIEU", "ANH_TRO_LY_GUI", "KHAC"] as const;
export type ImageKind = (typeof IMAGE_KINDS)[number];
export const CONFIDENCE = ["cao", "vua", "thap"] as const;
export type Confidence = (typeof CONFIDENCE)[number];

/**
 * Phần PHÂN TÍCH bắt buộc đứng đầu tham số của MỌI mục: AI phải viết ra mình hiểu gì và dựa vào đâu TRƯỚC khi điền tham số. Máy
 * chủ đọc phần này để ghi nhật ký, để dùng vai của ảnh, và để hỏi xác nhận khi AI tự nhận là chưa chắc; rồi bỏ nó đi trước khi
 * chạy lệnh thật.
 */
export const ANALYSIS_KEY = "phan_tich";

/**
 * Lược đồ của phần phân tích. Phần này lặp lại ở MỌI mục gửi cho AI nên chỉ giữ khuôn (kiểu, giá trị cho phép); lời giải thích
 * từng ô nằm MỘT lần ở ANALYSIS_GUIDE, đưa vào lời dặn (viết đủ ở cả 14 mục thì riêng phần này đã chiếm gần nửa yêu cầu).
 */
export const ANALYSIS_SCHEMA: JsonProp = {
  type: "object",
  description: "Viết TRƯỚC các tham số khác, theo mục PHẦN PHÂN TÍCH của lời dặn.",
  properties: {
    yeu_cau: { type: "string" },
    can_cu: { type: "string" },
    anh: {
      type: "array",
      items: { type: "object", properties: { so: { type: "integer" }, la: { type: "string", enum: [...IMAGE_KINDS] }, mo_ta: { type: "string" } }, required: ["so", "la"], additionalProperties: false },
    },
    chac_chan: { type: "string", enum: [...CONFIDENCE] },
    viec_con_lai: { type: "string" },
  },
  required: ["yeu_cau", "can_cu", "anh", "chac_chan"],
  additionalProperties: false,
};

/** Lời giải thích từng ô của phần phân tích, từng dòng một, cho lời dặn của bước phân tích (analysis.ts). */
export const ANALYSIS_GUIDE: readonly string[] = [
  "- yeu_cau: một câu, người ra lệnh muốn có gì trong tay sau lệnh này.",
  "- can_cu: lời nào trong lệnh, tin nào trong nhóm, điều gì nhìn thấy trong ảnh dẫn tới cách hiểu đó; và vì sao chọn mục này chứ không phải mục dễ nhầm với nó.",
  '- anh: mỗi ảnh đính kèm một dòng {"so": số thứ tự của ảnh, "la": loại ảnh, "mo_ta": vài chữ tả ảnh (chữ đọc được trên ảnh, món đồ gì)}. Không có ảnh đính kèm thì mảng rỗng. Loại ảnh:',
  "    LOGO = tệp logo, bản vẽ logo, hoặc ảnh chụp một hay nhiều nhãn / huy hiệu / hình in của CHÍNH khách này (thứ sẽ được đem làm, đem gắn). Ảnh chụp thì ghi ở mo_ta: có mấy logo, mỗi logo là gì, và vật thừa nào nằm quanh nó.",
  "    SAN_PHAM = cả một món đồ (áo, túi, mũ, hộp...) hoặc người mặc / cầm món đó.",
  "    MAU_THAM_CHIEU = tấm logo, nhãn, bảng hiệu thành phẩm của NƠI KHÁC, để làm theo kiểu đó.",
  "    ANH_TRO_LY_GUI = ảnh catalog, ảnh cách điệu, ảnh thiết kế do trợ lý tạo.",
  "    KHAC = ảnh chụp màn hình, tài liệu, ảnh không liên quan, hoặc không nhìn ra.",
  '- chac_chan: "cao" = lời và ảnh khớp rõ với mục đã chọn. "vua" = hợp lý nhất nhưng có suy đoán. "thap" = còn một cách hiểu khác đáng kể; với lệnh tạo ảnh, hệ thống sẽ hỏi người ra lệnh xác nhận trước khi làm.',
  '- viec_con_lai: không bắt buộc. CHỈ điền khi tin này nhờ thêm việc mà lời gọi này KHÔNG làm (một việc thuộc mục khác, hoặc logo vượt quá số tối đa của một lệnh). Viết một câu ngắn nêu đúng việc đó, ví dụ: cách điệu mẫu số 50 của logo "Sey Active khiên". Hệ thống nói lại nguyên câu này với người ra lệnh để họ biết việc đó CHƯA được làm, nên viết bằng lời nói với họ, không nhắc mã hay tên lệnh. Lời gọi này đã làm hết thì bỏ trống.',
];

/** Khai báo công cụ gửi cho AI (cùng khuôn với MCP): tên, lời mô tả đầy đủ, lược đồ tham số có phần phân tích đứng đầu. */
export type AnalystTool = { name: string; description: string; inputSchema: JsonObjectSchema };

export function toAnalystTools(tools: readonly McpTool[]): AnalystTool[] {
  return tools.map((t) => ({
    name: t.name,
    description: describeTool(t),
    inputSchema: { type: "object", properties: { [ANALYSIS_KEY]: ANALYSIS_SCHEMA, ...t.inputSchema.properties }, required: [ANALYSIS_KEY, ...(t.inputSchema.required ?? [])], additionalProperties: false },
  }));
}
