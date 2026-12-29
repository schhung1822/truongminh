// Nội dung khởi đầu cho kho kiến thức (Kiến thức xưởng / Thông tin doanh nghiệp), nạp bằng: npm run db:seed-knowledge
//
// NGUỒN: hồ sơ năng lực của xưởng (bản PDF 15 trang) và ghi chú "In may Trường Minh" do xưởng viết.
// NGUYÊN TẮC: chỉ ghi điều có trong hai tài liệu đó. Giá, thời gian sản xuất, phí mẫu, giao hàng, thanh toán, đổi trả,
// bảo hành, giờ làm việc, định dạng file KHÔNG có trong tài liệu nên không có bài nào ở đây: xưởng tự điền thêm trên giao diện.
// Bài viết bằng chữ thường (không Markdown) vì AI được dặn trả lời không Markdown và trang /business hiển thị nguyên văn.
// Mỗi bài ngắn, một chủ đề: khi vượt ngân sách ký tự của vai AI, hệ thống chọn cả bài theo độ liên quan (lib/knowledge/select.ts).

import type { AiRole, ProfileFieldKey, Visibility } from "../lib/knowledge/roles";

export type SeedArticle = {
  /** Khóa để nhận ra bài đã nạp: trùng tiêu đề thì bỏ qua (không ghi đè bài admin đã sửa). */
  title: string;
  category: string;
  visibility: Visibility;
  roles: AiRole[];
  tags: string[];
  priority: number;
  alwaysInclude?: boolean;
  body: string;
};

export type SeedProfileField = { value: string; visibility: Visibility };

const ALL: AiRole[] = ["SALE_ASSISTANT", "DRAFT_REPLY", "CARE_PLANNER"];
const SALE_AND_DRAFT: AiRole[] = ["SALE_ASSISTANT", "DRAFT_REPLY"];
const SALE_ONLY: AiRole[] = ["SALE_ASSISTANT"];

/** Hồ sơ doanh nghiệp. Trường nào tài liệu không có (giờ làm việc, Zalo, fanpage, khu vực giao, thanh toán) thì để trống. */
export const PROFILE_SEED: Partial<Record<ProfileFieldKey, SeedProfileField>> = {
  tradeName: { value: "Công ty TNHH Dịch vụ và Sản xuất Trường Minh (In May Trường Minh)", visibility: "PUBLIC" },
  intro: {
    value:
      "Thành lập năm 2015, Trường Minh là xưởng chuyên gia công và tư vấn công đoạn hoàn thiện cuối cho hàng may mặc, thời trang: in, thêu, ép nhiệt, cắt khắc laser, đính đá, nhận từ 50 sản phẩm mỗi mẫu. " +
      "Xưởng có đủ công nghệ tại một nơi nên kết hợp được nhiều kỹ thuật trên cùng một sản phẩm, và có kho phôi sẵn (mạnh về thể thao nam).",
    visibility: "PUBLIC",
  },
  address: { value: "Xưởng in: Lô 08-07, Cụm công nghiệp Ninh Hiệp, Phù Đổng, Hà Nội (địa chỉ cũ: Ninh Hiệp, Gia Lâm, Hà Nội)", visibility: "PUBLIC" },
  hotline: { value: "0988 668 688", visibility: "PUBLIC" },
  // Hồ sơ năng lực ghi hai tên miền khác nhau (bìa và trang pháp lý: intruongminh.com; bìa sau: inmaytruongminh.com).
  // Để NỘI BỘ cho tới khi xưởng xác nhận, tránh nháp gửi khách ghi sai website.
  website: { value: "www.intruongminh.com", visibility: "INTERNAL" },
};

export const ARTICLE_SEEDS: SeedArticle[] = [
  /* ---------- Dịch vụ và sản phẩm ---------- */
  {
    title: "Tổng quan: Trường Minh làm những gì",
    category: "dich-vu",
    visibility: "PUBLIC",
    roles: ALL,
    tags: ["tổng quan", "dịch vụ", "làm được gì", "gia công", "in", "thêu", "ép nhiệt", "laser", "đính đá", "phôi"],
    priority: 100,
    alwaysInclude: true,
    body: `Trường Minh (In May Trường Minh) chuyên gia công và tư vấn công đoạn hoàn thiện cuối cho hàng may mặc, thời trang. Nhận từ 50 sản phẩm mỗi mẫu.
Các dịch vụ chính:
- In lưới cao cấp (in lụa thủ công, nhiều hiệu ứng).
- In PET kỹ thuật số (DTF, decal ép nhiệt).
- In kỹ thuật số trực tiếp lên áo (DTG).
- In chuyển nhiệt trên bán thành phẩm hoặc nguyên cây vải, kèm cắt laser định vị.
- Thêu vi tính, thêu ép chân keo (logo, patch, huy hiệu).
- Decal chuyển nhiệt và khắc laser (khắc, đục lỗ, đốt màu trên decal và vải).
- Đính đá.
- Kết hợp nhiều kỹ thuật, hiệu ứng trên cùng một sản phẩm.
- Phôi áo quần có sẵn, mạnh về thể thao nam.
- Cung cấp nguyên phụ liệu ngành in PET.
- Tư vấn bảng mẫu vải TiMo và phụ liệu Fuli khi khách cần.`,
  },
  {
    title: "Điểm mạnh của xưởng",
    category: "dich-vu",
    visibility: "PUBLIC",
    roles: ALL,
    tags: ["điểm mạnh", "ưu điểm", "lợi thế", "vì sao chọn", "khác biệt", "uy tín"],
    priority: 90,
    body: `- Đủ công nghệ trong một xưởng nên kết hợp được nhiều kỹ thuật, hiệu ứng trên cùng một sản phẩm.
- Nhận số lượng nhỏ, chỉ từ 50 sản phẩm mỗi mẫu, đồng thời đáp ứng được đơn hàng lớn.
- Linh động, bóc tách từng khâu sản xuất để khách chủ động.
- Ra hàng nhanh, chủ động trong khâu sản xuất, kiểm soát chất lượng từng công đoạn.
- Có kho phôi sẵn đa dạng cho khách chọn, đặc biệt phôi thể thao nam cao cấp.
- Hoạt động từ năm 2015, hơn 10 năm làm in, thêu, ép nhiệt, may mặc; là đối tác của nhiều thương hiệu, doanh nghiệp trên toàn quốc.`,
  },
  {
    title: "Phôi áo quần có sẵn",
    category: "dich-vu",
    visibility: "PUBLIC",
    roles: ALL,
    tags: ["phôi", "áo phôi", "áo trơn", "sẵn hàng", "thể thao nam", "áo thun", "polo", "áo khoác", "hoodie", "tanktop", "quần short", "bộ thể thao", "đồng phục"],
    priority: 60,
    body: `Xưởng có sẵn hàng phôi (áo quần may sẵn chưa in, thêu) chuyên ngành thời trang thể thao nam: đa dạng mẫu mã, kiểu dáng, màu sắc, chất liệu.
- Mẫu phôi tiêu biểu: áo thun, áo polo, áo thể thao, áo khoác, áo hoodie, áo dài tay, áo tanktop, quần short, quần dài, bộ thể thao.
- Phôi bền, đạt tiêu chuẩn để sản xuất và in, thêu logo. Đáp ứng số lượng lớn, ổn định, nhanh.
- Ngoài thể thao nam, xưởng nhận hợp tác phát triển mẫu cho các ngành hàng khác: thời trang công sở, thời trang nữ, trẻ em, đồng phục, đồ gia dụng.
- Một số mã phôi có trong hồ sơ: P96065, P1816, P7925 (áo khoác), P8901 (quần dài).
Màu, size, tồn kho và giá của từng mã không có trong tài liệu này, cần kiểm tra với kho trước khi trả lời khách.`,
  },
  {
    title: "Kết hợp nhiều kỹ thuật trên cùng một sản phẩm",
    category: "dich-vu",
    visibility: "PUBLIC",
    roles: ALL,
    tags: ["kết hợp", "đa kỹ thuật", "nhiều công nghệ", "hiệu ứng", "applique", "ép kim", "phù điêu", "đinh tán", "vải phối", "TPU"],
    priority: 60,
    body: `Xưởng có đủ công nghệ tại một nơi nên kết hợp được nhiều kỹ thuật vào cùng một ý tưởng sản phẩm: thẩm mỹ cao, tối ưu chi phí, ra hàng nhanh, chủ động toàn bộ khâu sản xuất.
Các kỹ thuật thường kết hợp:
- Thêu vi tính: hình sắc nét, bền.
- In chuyển nhiệt: màu đa dạng, hình sống động.
- In PET, TPU: hiệu ứng đặc biệt, bề mặt mịn, sắc nét.
- Ép nhiệt, ép kim: điểm nhấn sang trọng.
- Đính đá, đinh tán: hiệu ứng nổi bật.
- Applique, vải phối: tạo chiều sâu.
- Phù điêu, cao su: hiệu ứng 3D, bền.
Ví dụ sản phẩm đã làm: thêu + applique vải + in; in + thêu + đính đá; in + ép kim + đính đá; thêu + in + đinh tán; applique vải + in + thêu; in + phù điêu + ép kim.`,
  },
  {
    title: "Cung cấp nguyên phụ liệu ngành in PET",
    category: "dich-vu",
    visibility: "PUBLIC",
    roles: ALL,
    tags: ["nguyên phụ liệu", "NPL", "mực PET", "mực DTF", "màng PET", "bột keo", "Sunman", "đầu in", "bo mạch", "bán mực"],
    priority: 40,
    body: `Ngoài dịch vụ in, xưởng cung cấp nguyên phụ liệu ngành in PET cho các xưởng in và đơn vị sản xuất:
- Màng PET (đủ kích thước).
- Mực in PET (Sunman chính hãng).
- Bột keo nóng chảy (DTF powder).
- Phụ liệu khác: màng ép, film bảo vệ.
- Linh kiện máy: đầu kim phun, bo mạch.
Nguồn hàng ổn định, có hỗ trợ kỹ thuật. Giá và quy cách từng loại không có trong tài liệu này, cần hỏi quản lý.`,
  },
  {
    title: "Tư vấn vải TiMo và phụ liệu Fuli",
    category: "dich-vu",
    visibility: "PUBLIC",
    roles: SALE_AND_DRAFT,
    tags: ["vải", "TiMo", "phụ liệu", "Fuli", "bảng mẫu vải", "tư vấn vải"],
    priority: 20,
    body: `Ngoài gia công, xưởng tư vấn và hỗ trợ khách về bảng mẫu vải TiMo và phụ liệu Fuli nếu khách có nhu cầu. Chi tiết mẫu vải, phụ liệu và giá cần hỏi quản lý.`,
  },

  /* ---------- Công nghệ sản xuất ---------- */
  {
    title: "In lưới cao cấp (in lụa): các kiểu in",
    category: "cong-nghe",
    visibility: "PUBLIC",
    roles: ALL,
    tags: ["in lưới", "in lụa", "cao thành", "chân đinh", "keo mỏng", "mực nước", "bột nổi", "in nhung", "mực nhũ", "phản quang", "dạ quang", "phát quang", "CMYK", "in 3D", "sơn mài", "giả da"],
    priority: 50,
    body: `In lưới là kiểu in thủ công, in được trên đa dạng chất liệu vải và màu vải bằng mực cao su, hình in đẹp, phối màu độc đáo. Trên cùng một mẫu có thể kết hợp nhiều loại mực và nhiều kiểu in.
Các kiểu in lưới:
- In cao thành, chân đinh: dùng keo và mực cao thành để tăng độ cao, độ dày của hình in mà vẫn bám chắc trên vải; độ cao chỉnh theo yêu cầu. Hợp hình in ít màu.
- In keo mỏng: hình dày trung bình, màu tươi sáng. Hợp hình nhiều màu, kích thước vừa và lớn.
- In mực nước: mực lỏng thấm vào vải, độ bền rất cao. Chỉ dành cho vải sáng màu, ưu tiên vải trắng.
- In bột nổi: in xong sấy và ép ở nhiệt độ cao thì hình nổi lên. Hợp hình in ít màu.
- In nhung: dùng giấy đã cấy nhung sẵn rồi ép chuyển vào mặt vải.
- In mực nhũ: mực có ánh kim tuyến, các màu cơ bản như vàng, bạc, xanh.
- In phản quang, dạ quang: mực đặc biệt tự phát sáng khi thiếu ánh sáng.
- In CMYK: phối 4 màu Cyan, Magenta, Yellow, Black để ra hình nhiều màu chân thật.
- Xưởng còn làm in 3D lưới, in sơn mài, in mực giả da (chưa có mô tả chi tiết trong tài liệu, cần hỏi kỹ thuật).`,
  },
  {
    title: "In PET kỹ thuật số (DTF, decal ép nhiệt)",
    category: "cong-nghe",
    visibility: "PUBLIC",
    roles: ALL,
    tags: ["in PET", "DTF", "decal ép nhiệt", "ép nhiệt", "dập nhiệt", "hình ảnh chụp", "số lượng ít", "logo", "túi", "balo", "mũ nón", "giày dép"],
    priority: 50,
    body: `In hình lên màng PET rồi ép nhiệt lên sản phẩm.
- Cơ động: bán thành phẩm hay thành phẩm (áo đã may xong) đều ép được.
- In được trên đa dạng chất liệu và bề mặt phẳng.
- Màu tươi sáng, chân thật, chính xác; in được hình như ảnh chụp, hiệu ứng phản quang, nhũ.
- Màng mỏng, mịn, dai và mềm, không gây cộm khi mặc.
- Bám tốt, độ bền hình in đảm bảo trên 10 lần giặt.
- Nhận số lượng nhỏ, tối thiểu 50 sản phẩm mỗi mẫu. Thời gian in nhanh.
- Dùng cho: logo thời trang, túi, balo, phụ kiện, mũ nón, giày dép, nội thất, quà tặng.`,
  },
  {
    title: "In kỹ thuật số trực tiếp lên áo (DTG)",
    category: "cong-nghe",
    visibility: "PUBLIC",
    roles: ALL,
    tags: ["DTG", "in trực tiếp", "in phun", "in kỹ thuật số", "áo tối màu", "áo sáng màu", "hình phức tạp", "không cứng"],
    priority: 50,
    body: `Máy DTG giữ áo ở vị trí cố định và phun mực chuyên dụng trực tiếp lên vải, mực được sợi vải hấp thụ.
- In được hình nhiều màu, kể cả thiết kế phức tạp. Hình sắc nét, độ bền cao.
- Không bị cảm giác khô cứng tại hình in như in lụa, in decal.
- Cơ động: in được cả bán thành phẩm và thành phẩm.
- In được trên cả áo sáng màu và áo tối màu.
- Nhận số lượng nhỏ, từ 50 sản phẩm mỗi mẫu. Thời gian nhanh.`,
  },
  {
    title: "In chuyển nhiệt",
    category: "cong-nghe",
    visibility: "PUBLIC",
    roles: ALL,
    tags: ["chuyển nhiệt", "in chuyển nhiệt", "nguyên cây", "cây vải", "in tràn", "họa tiết", "nylon", "vải mộc", "FOB", "hàng gấp"],
    priority: 50,
    body: `In hình lên giấy chuyên dụng rồi ép giấy lên vải, mực chuyển sang thấm vào sợi vải, độ bền cao.
- Cơ động: in được trên bán thành phẩm hoặc nguyên cây vải. In nguyên cây làm theo sơ đồ cắt.
- Từ một màu mộc trắng in ra được mọi màu vải và họa tiết khách muốn. Không giới hạn số màu của hình in.
- Có đội thiết kế nhiều kinh nghiệm hỗ trợ.
- Hạn chế: kén chất liệu. Theo hồ sơ của xưởng, hình in sắc nét trên vải có thành phần nylon trên 80%.
- Xưởng có sẵn một số chất vải chuyển nhiệt thông dụng (phông, sơ mi) để xử lý các đơn gấp, hàng FOB của khách.
Thường đi kèm cắt laser định vị (xem bài Cắt laser định vị).`,
  },
  {
    title: "Cắt laser định vị",
    category: "cong-nghe",
    visibility: "PUBLIC",
    roles: SALE_AND_DRAFT,
    tags: ["cắt laser", "laze", "lazer", "định vị", "cắt vải", "bán thành phẩm", "đục lỗ", "tưa vải", "sơ đồ cắt"],
    priority: 40,
    body: `Đi cùng hệ thống in chuyển nhiệt là máy cắt laser định vị, cắt bán thành phẩm từ cây vải đã in.
- Cắt đúng vị trí hình in, chính xác 100%, thay cho trải và cắt tay dễ lệch.
- Hạn chế 95% bụi bám mặt vải in.
- Đường cắt sắc nét, vải không bị tưa nên công đoạn may nhanh và thuận tiện hơn.
- Đục lỗ, khắc, tạo hình bằng tia laser trên các chất liệu vải.
- Xưởng cũng nhận cắt vải bằng laser và lên chân keo cho vải.`,
  },
  {
    title: "Thêu vi tính và thêu ép chân keo",
    category: "cong-nghe",
    visibility: "PUBLIC",
    roles: ALL,
    tags: ["thêu", "thêu vi tính", "chân keo", "ép keo", "patch", "huy hiệu", "logo thêu", "emblem", "nhãn thêu", "phù hiệu", "cắt biên", "mũ", "balo"],
    priority: 50,
    body: `Xưởng nhận thêu vi tính logo, patch, huy hiệu, chữ và hình theo yêu cầu.
- Đường thêu sắc nét, form thêu chắc.
- Lên chân keo cho logo thêu để ép nhiệt lên áo, mũ, túi, balo, giày dép và phụ kiện. Ép được cả trên áo đã thành phẩm, keo bám chắc.
- Cắt laser, cắt biên theo nhiều hình dạng. Nhận cắt vải bằng laser và lên chân keo cho vải.
- Hợp làm logo, patch đồng phục, huy hiệu câu lạc bộ, nhãn thêu, emblem thời trang, đồ thể thao, quà tặng.
- Làm được từ số lượng nhỏ đến đơn hàng lớn, cả đơn mẫu lẫn sản xuất số lượng lớn. Hỗ trợ làm mẫu nhanh theo yêu cầu.`,
  },
  {
    title: "Decal chuyển nhiệt và khắc laser",
    category: "cong-nghe",
    visibility: "PUBLIC",
    roles: ALL,
    tags: ["decal", "đề can", "khắc laser", "laze", "lazer", "nano", "đục lỗ", "đốt màu", "chồng lớp", "phản quang", "nổi khối", "kim loại", "áo lông vũ", "áo phao", "tem nhãn", "thiệp mời", "gỗ", "đá"],
    priority: 55,
    body: `Giải pháp decal chuyển nhiệt và khắc laser cho thời trang, may mặc và nhiều ứng dụng khác.
- Khắc laser Nano trên nhiều chất liệu decal.
- Đục lỗ bằng laser trên quần áo đã hoàn thiện.
- Đốt màu, chồng lớp, khắc họa tiết trên vải.
- Khắc thiệp mời, gỗ, đá và các vật liệu khác.
- Có hệ thống máy ép đời mới, xử lý được việc ép trên áo lông vũ, áo bông và các loại vải dễ bóng mặt.
Ứng dụng: logo thời trang trên quần áo, phụ kiện; nhãn, tem cao cấp có hiệu ứng đặc biệt; hiệu ứng bề mặt kim loại, phản quang, nứt màu, nổi khối, đa lớp, vân bề mặt; trang trí trực tiếp trên thành phẩm; quà tặng, thiệp mời.
Các chất liệu decal đang có, công nghệ và độ dày từng loại: xem danh sách chất liệu của hệ thống.`,
  },
  {
    title: "Đính đá",
    category: "cong-nghe",
    visibility: "PUBLIC",
    roles: ALL,
    tags: ["đính đá", "đá", "hạt", "lấp lánh", "hotfix", "đinh tán", "họa tiết đá"],
    priority: 40,
    body: `Đính đá tạo họa tiết lấp lánh, tinh xảo trên nhiều chất liệu vải, làm điểm nhấn sang trọng cho sản phẩm thời trang.
- Đa dạng loại hạt, màu sắc, kích cỡ.
- Lên mẫu theo yêu cầu.
- Độ bám dính cao nhờ công nghệ mới.
- Hoa văn tinh xảo, sắc nét.`,
  },

  /* ---------- Thông số, năng lực ---------- */
  {
    title: "Năng lực máy móc và sản lượng",
    category: "thong-so",
    visibility: "INTERNAL",
    roles: SALE_ONLY,
    tags: ["năng lực", "công suất", "sản lượng", "số máy", "chuyền in", "đơn lớn", "bao nhiêu máy", "pcs/ngày"],
    priority: 30,
    body: `Số liệu theo hồ sơ năng lực của xưởng:
- In lưới: 13 chuyền in tay, 1.000 đến 2.000 pcs mỗi chuyền mỗi ngày.
- In PET: 4 dàn máy in PET kỹ thuật số cùng các máy cắt decal, 500 đến 1.200 pcs mỗi máy mỗi ngày.
- In chuyển nhiệt: 6 máy, công suất 90 m2 mỗi máy mỗi giờ.
- Cắt laser định vị: 6 máy, công suất 100 m mỗi máy mỗi giờ, mỗi ngày hàng nghìn sản phẩm cắt hoàn thiện.
- In DTG: có các dàn máy in phun trực tiếp (hồ sơ không ghi số máy).
Lưu ý: đây là công suất máy, không phải thời gian giao hàng. Thời gian sản xuất của từng đơn phải hỏi quản lý xưởng, không tự suy ra từ các số này.`,
  },

  /* ---------- Đơn hàng ---------- */
  {
    title: "Số lượng tối thiểu mỗi đơn",
    category: "don-hang",
    visibility: "PUBLIC",
    roles: SALE_AND_DRAFT,
    tags: ["số lượng tối thiểu", "tối thiểu", "MOQ", "ít nhất", "bao nhiêu cái", "số lượng ít", "50 sản phẩm", "đơn nhỏ"],
    priority: 80,
    // luôn kèm: khách hỏi "in 30 áo có nhận không" thường không trùng chữ nào với bài, mà trả lời sai thì hỏng việc
    alwaysInclude: true,
    body: `Xưởng nhận từ 50 sản phẩm mỗi mẫu.
- In PET: tối thiểu 50 sản phẩm mỗi mẫu.
- In DTG: từ 50 sản phẩm mỗi mẫu.
- Thêu: làm được từ số lượng nhỏ đến đơn hàng lớn, có hỗ trợ làm mẫu.
Đơn dưới 50 sản phẩm mỗi mẫu: tài liệu chưa có quy định, cần hỏi quản lý trước khi nhận.`,
  },
  {
    title: "Xưởng nhận hàng ở dạng nào: cây vải, bán thành phẩm, thành phẩm",
    category: "don-hang",
    visibility: "PUBLIC",
    roles: SALE_AND_DRAFT,
    tags: ["cây vải", "nguyên cây", "bán thành phẩm", "BTP", "thành phẩm", "áo may sẵn", "áo đã may", "gửi hàng", "dạng hàng"],
    priority: 60,
    body: `Tùy công nghệ, xưởng nhận hàng ở các dạng sau:
- Nguyên cây vải: in chuyển nhiệt nguyên cây theo sơ đồ cắt, rồi cắt laser định vị thành bán thành phẩm.
- Bán thành phẩm (vải đã cắt, chưa may): in chuyển nhiệt, in PET, in DTG.
- Thành phẩm (áo quần đã may xong): in PET ép nhiệt, in DTG, logo thêu ép chân keo, đục lỗ laser, decal ép nhiệt.
Xưởng bóc tách từng khâu sản xuất để khách chủ động. Với in lưới và đính đá, tài liệu chưa ghi rõ nhận dạng hàng nào, cần hỏi kỹ thuật.`,
  },

  /* ---------- Câu hỏi thường gặp ---------- */
  {
    title: "Hỏi: Áo đã may xong có in, ép hay thêu logo được không?",
    category: "faq",
    visibility: "PUBLIC",
    roles: SALE_AND_DRAFT,
    tags: ["áo may sẵn", "áo đã may", "thành phẩm", "áo có sẵn", "in lên áo", "ép logo"],
    priority: 30,
    body: `Được. Trên áo đã may xong xưởng làm được: in PET ép nhiệt, in DTG trực tiếp, ép logo thêu có chân keo, ép decal chuyển nhiệt, đục lỗ bằng laser.`,
  },
  {
    title: "Hỏi: Áo tối màu có in được không?",
    category: "faq",
    visibility: "PUBLIC",
    roles: SALE_AND_DRAFT,
    tags: ["áo tối màu", "áo đen", "vải đậm màu", "màu vải", "vải sáng màu", "vải trắng"],
    priority: 30,
    body: `Được. In DTG in được cả áo sáng màu và áo tối màu. In lưới in được trên đa dạng màu vải. Riêng in mực nước chỉ dành cho vải sáng màu, ưu tiên vải trắng.`,
  },
  {
    title: "Hỏi: Áo lông vũ, áo bông, vải dễ bóng mặt có ép được không?",
    category: "faq",
    visibility: "PUBLIC",
    roles: SALE_AND_DRAFT,
    tags: ["áo lông vũ", "áo phao", "áo bông", "bóng mặt", "vải khó ép", "ép nhiệt"],
    priority: 30,
    body: `Được. Xưởng có hệ thống máy ép đời mới, xử lý được việc ép trên áo lông vũ, áo bông và các loại vải dễ bóng mặt.`,
  },
  {
    title: "Hỏi: Hình nhiều màu hoặc hình như ảnh chụp thì in bằng cách nào?",
    category: "faq",
    visibility: "PUBLIC",
    roles: SALE_AND_DRAFT,
    tags: ["nhiều màu", "ảnh chụp", "hình phức tạp", "full màu", "chuyển màu", "hình ảnh thật"],
    priority: 30,
    body: `Có mấy cách: in PET (màu như ảnh chụp), in DTG (hình nhiều màu, thiết kế phức tạp), in chuyển nhiệt (không giới hạn số màu, nhưng kén chất liệu vải), in lưới CMYK. Chọn cách nào còn tùy chất liệu vải, số lượng và dạng hàng.`,
  },
  {
    title: "Hỏi: Xưởng có sẵn áo để in không, hay khách phải gửi áo tới?",
    category: "faq",
    visibility: "PUBLIC",
    roles: SALE_AND_DRAFT,
    tags: ["có sẵn áo", "phôi", "áo trơn", "gửi áo", "mang áo tới", "hàng của khách"],
    priority: 30,
    body: `Cả hai đều được. Xưởng nhận gia công trên hàng của khách, đồng thời có kho phôi sẵn (mạnh về thể thao nam: áo thun, polo, áo khoác, hoodie, tanktop, quần short, quần dài, bộ thể thao) để khách chọn rồi in, thêu logo.`,
  },
  {
    title: "Hỏi: Hình in có bền không?",
    category: "faq",
    visibility: "PUBLIC",
    roles: SALE_AND_DRAFT,
    tags: ["độ bền", "bền không", "giặt", "bong tróc", "phai màu", "bao nhiêu lần giặt"],
    priority: 30,
    body: `Theo hồ sơ của xưởng: in PET bám tốt, độ bền hình in đảm bảo trên 10 lần giặt; in mực nước thấm vào vải nên độ bền rất cao; in DTG và in chuyển nhiệt có độ bền cao. Tài liệu chưa có số lần giặt cụ thể cho các kiểu in khác và chưa có chính sách bảo hành.`,
  },
  {
    title: "Hỏi: Xưởng có làm mẫu trước không?",
    category: "faq",
    visibility: "PUBLIC",
    roles: SALE_AND_DRAFT,
    tags: ["làm mẫu", "mẫu thử", "lên mẫu", "duyệt mẫu", "sample"],
    priority: 30,
    body: `Có. Thêu: hỗ trợ làm mẫu nhanh theo yêu cầu. Đính đá: lên mẫu theo yêu cầu. Xưởng cũng nhận hợp tác phát triển mẫu cho các ngành hàng thời trang. Phí làm mẫu, thời gian làm mẫu và việc trừ phí mẫu vào đơn chưa có trong tài liệu, cần hỏi quản lý.`,
  },

  /* ---------- Kịch bản tư vấn (nội bộ) ---------- */
  {
    title: "Gợi ý chọn công nghệ theo nhu cầu của khách",
    category: "kich-ban",
    visibility: "INTERNAL",
    roles: SALE_ONLY,
    tags: ["chọn công nghệ", "nên in kiểu gì", "tư vấn", "phù hợp", "so sánh", "in gì đẹp", "nên dùng"],
    priority: 70,
    body: `Gợi ý rút từ đặc điểm từng công nghệ trong hồ sơ của xưởng, không phải quy định cứng. Ca khó thì hỏi kỹ thuật.
- Số lượng ít (từ 50), hình nhiều màu hoặc như ảnh chụp: in PET hoặc in DTG.
- Muốn hình in mềm, không cứng tại hình in: in DTG; vải sáng màu có thể in mực nước.
- Số lượng lớn, hình ít màu, cần hiệu ứng nổi, dày, nhũ, phản quang, nhung: in lưới.
- Họa tiết phủ cả tấm vải, in từ vải mộc trắng ra màu: in chuyển nhiệt nguyên cây kèm cắt laser định vị (kén vải, xem bài In chuyển nhiệt).
- Logo cần nổi, chắc, sang: thêu. Cần gắn lên đồ đã may, mũ, túi, giày: thêu ép chân keo.
- Hiệu ứng kim loại, phản quang, nổi khối, đa lớp; áo lông vũ, áo bông: decal chuyển nhiệt và khắc laser.
- Cần lấp lánh: đính đá.
- Hàng đã may xong: in PET, in DTG, thêu chân keo, decal ép nhiệt, đục lỗ laser.
- Khách muốn sản phẩm khác biệt: đề xuất kết hợp nhiều kỹ thuật trên cùng một sản phẩm.`,
  },
  {
    title: "Những điều cần hỏi khách trước khi tư vấn kỹ thuật",
    category: "kich-ban",
    visibility: "INTERNAL",
    roles: SALE_ONLY,
    tags: ["hỏi khách", "lấy thông tin", "tiếp nhận", "khách mới", "lên đơn", "checklist", "cần biết gì"],
    priority: 60,
    body: `Danh sách gợi ý để sale lấy đủ thông tin trước khi hỏi kỹ thuật hoặc báo lại khách:
- Sản phẩm gì, hàng đang ở dạng nào: cây vải, bán thành phẩm hay đã may xong (mỗi công nghệ nhận dạng hàng khác nhau).
- Chất liệu và màu vải (in chuyển nhiệt kén chất liệu; in mực nước chỉ hợp vải sáng màu).
- Số lượng mỗi mẫu (xưởng nhận từ 50 sản phẩm mỗi mẫu).
- Kích thước và vị trí hình trên sản phẩm.
- Hình có mấy màu, có cần hiệu ứng gì không (nổi, nhũ, phản quang, đính đá, thêu).
- Khách đã có file thiết kế hoặc ảnh mẫu chưa.
- Khách tự có hàng hay cần lấy phôi của xưởng.
- Khách cần hàng khi nào.
Giá, thời gian sản xuất, phí mẫu, giao hàng, thanh toán chưa có trong tài liệu: không tự trả lời, hỏi quản lý rồi báo khách.`,
  },

  /* ---------- Bài đăng chăm sóc nhóm ---------- */
  {
    title: "Ý chính nên nhấn trong bài đăng chăm sóc nhóm",
    category: "cham-soc",
    visibility: "PUBLIC",
    roles: ["CARE_PLANNER"],
    tags: ["bài đăng", "chăm sóc nhóm", "thông điệp", "nhấn mạnh"],
    priority: 80,
    alwaysInclude: true,
    body: `Các ý lấy từ hồ sơ năng lực của xưởng, nên xoay vòng trong bài đăng:
- Đủ công nghệ in, thêu, ép nhiệt, laser, đính đá trong một xưởng; kết hợp nhiều kỹ thuật trên cùng một sản phẩm.
- Nhận từ 50 sản phẩm mỗi mẫu, vẫn đáp ứng đơn hàng lớn.
- Ra hàng nhanh, chủ động khâu sản xuất.
- Có phôi sẵn, mạnh về thể thao nam.
- Bốn giá trị: chất lượng là nền tảng, uy tín là cam kết, sáng tạo là động lực, hiệu quả là mục tiêu. Phương châm: Không ngừng học hỏi, sáng tạo.
Xưởng chưa cung cấp giá, khuyến mãi, thời gian giao hàng, bảo hành nên không nhắc các ý này trong bài đăng.`,
  },

  /* ---------- Khác ---------- */
  {
    title: "Giới thiệu công ty: lịch sử, tầm nhìn, giá trị cốt lõi",
    category: "khac",
    visibility: "PUBLIC",
    roles: ALL,
    tags: ["giới thiệu", "lịch sử", "thành lập", "tầm nhìn", "sứ mệnh", "giá trị cốt lõi", "công ty", "bao nhiêu năm"],
    priority: 20,
    body: `Công ty TNHH Dịch vụ và Sản xuất Trường Minh thành lập ngày 17/3/2015, khởi đầu từ một xưởng in nhỏ phục vụ các đơn in, thêu tại Hà Nội.
- 2017: đầu tư thêm máy móc, mở rộng dây chuyền sản xuất.
- 2019: phát triển thêm dịch vụ thêu, ép nhiệt, may mặc.
- 2021: mở rộng xưởng, tăng công suất để đáp ứng đơn hàng lớn.
- 2025: là đối tác tin cậy của nhiều thương hiệu trên toàn quốc.
- Mục tiêu 2030: là đơn vị hợp tác uy tín, chắp cánh cho các thương hiệu Việt Nam vươn tầm quốc tế.
Tầm nhìn: trở thành đơn vị hợp tác uy tín hàng đầu Việt Nam trong lĩnh vực in ấn, thêu và may mặc.
Sứ mệnh: tạo ra sản phẩm in, thêu, may mặc đa dạng, chất lượng cao, mang lại hiệu quả kinh tế và giá trị thương hiệu cho khách hàng.
Giá trị cốt lõi: chất lượng, uy tín, sáng tạo, hiệu quả. Phương châm: Không ngừng học hỏi, sáng tạo.`,
  },
  {
    title: "Liên hệ với xưởng",
    category: "khac",
    visibility: "PUBLIC",
    roles: SALE_AND_DRAFT,
    tags: ["liên hệ", "số điện thoại", "hotline", "email", "địa chỉ", "xưởng ở đâu", "đến xưởng"],
    priority: 70,
    body: `- Điện thoại: 0988 668 688.
- Email: intruongminh.info@gmail.com.
- Xưởng in: Lô 08-07, Cụm công nghiệp Ninh Hiệp, Phù Đổng, Hà Nội (địa chỉ cũ: Ninh Hiệp, Gia Lâm, Hà Nội).
Giờ làm việc chưa có trong tài liệu, cần hỏi quản lý trước khi hẹn khách tới xưởng.`,
  },
  {
    title: "Thông tin pháp lý công ty (làm hợp đồng, hóa đơn)",
    category: "khac",
    visibility: "INTERNAL",
    roles: SALE_ONLY,
    tags: ["pháp lý", "mã số thuế", "MST", "tên công ty", "hợp đồng", "hóa đơn", "vốn điều lệ", "trụ sở", "website"],
    priority: 20,
    body: `Theo trang pháp lý trong hồ sơ năng lực:
- Tên đầy đủ: Công ty TNHH Dịch vụ và Sản xuất Trường Minh.
- Tên tiếng Anh: Truong Minh Services and Production Company Limited.
- Tên viết tắt: SPTM CO.,LTD.
- Mã số thuế: 0106768641.
- Vốn điều lệ: 5.000.000.000 đồng (năm tỉ đồng).
- Trụ sở chính: Xóm 5, xã Ninh Hiệp, huyện Gia Lâm, Hà Nội.
- Điện thoại: +84 988 668 688. Email: intruongminh.info@gmail.com.
- Ngày thành lập: 17/3/2015.
- Website: hồ sơ ghi www.intruongminh.com ở bìa và trang pháp lý, nhưng bìa sau ghi inmaytruongminh.com. Chưa rõ tên miền nào đang dùng, hỏi quản lý trước khi gửi khách.
Thông tin tài khoản ngân hàng chưa có trong tài liệu.`,
  },
  {
    title: "Đối tác và khách hàng tiêu biểu",
    category: "khac",
    visibility: "INTERNAL",
    roles: SALE_ONLY,
    tags: ["đối tác", "khách hàng", "thương hiệu", "đã làm cho ai", "kinh nghiệm", "uy tín"],
    priority: 20,
    body: `Danh sách ghi trong hồ sơ năng lực của xưởng:
- Thương hiệu: S.Y.N, Wika, Kaiwin, Torano, YoDy, Bulbal, Egan, Keepfly, Zocker, Coolmate.
- Doanh nghiệp: Công ty CP Thời trang Quốc tế Thuận Thành; Công ty CP Sản xuất Thương mại Maika; Công ty TNHH Phát triển Nguồn lực Việt Nam, nhà máy Adrem Vina; Công ty CP May Xuất khẩu Việt Thái; Công ty TNHH Dệt may Hoàng Hưng; Công ty CP Xuất nhập khẩu May Anh Vũ; Jiangsu Guotai Huasheng Industrial (HK) Co., Limited; Công ty TNHH Saemy; Công ty TNHH TY&CO.
Các logo thương hiệu quốc tế xuất hiện trong ảnh mẫu của hồ sơ không nằm trong danh sách đối tác này, không nói với khách là xưởng làm hàng cho các thương hiệu đó.`,
  },
  {
    title: "Giải thích từ ngữ hay dùng trong xưởng",
    category: "khac",
    visibility: "INTERNAL",
    roles: SALE_ONLY,
    tags: ["từ ngữ", "thuật ngữ", "viết tắt", "nghĩa là gì", "BTP", "PCS", "NPL", "phôi", "chân keo", "cao thành", "FOB", "DTF", "DTG", "applique", "ép kim", "phù điêu"],
    priority: 30,
    body: `Giải nghĩa theo cách dùng phổ biến trong ngành, để người mới dễ hiểu:
- BTP: bán thành phẩm, vải đã cắt thành chi tiết nhưng chưa may.
- Thành phẩm: áo quần đã may xong.
- PCS, pcs, SP: sản phẩm, tính theo cái.
- NPL: nguyên phụ liệu.
- Phôi: áo quần may sẵn chưa in, thêu.
- Cây vải: cuộn vải nguyên, chưa cắt.
- Sơ đồ cắt: bản xếp các chi tiết của áo quần trên khổ vải để cắt.
- Chân keo: lớp keo ở mặt sau logo thêu hoặc miếng vải, ép nhiệt là dính lên sản phẩm.
- Ép nhiệt, dập nhiệt: dùng máy ép nóng để hình in, decal hoặc logo bám lên vải.
- In lưới, in lụa: in thủ công qua khung lưới.
- Cao thành: hình in dày, nổi cao khỏi mặt vải.
- In PET, DTF: in hình lên màng PET rồi ép nhiệt sang sản phẩm.
- DTG: in phun trực tiếp lên áo.
- Applique: đắp miếng vải lên nền vải để tạo hình.
- Ép kim: ép lớp nhũ kim loại lên hình.
- Phù điêu: hiệu ứng nổi khối 3D.
- Hàng FOB: đơn hàng mà bên sản xuất tự lo nguyên phụ liệu và giao thành phẩm.
- Toa hàng: đơn hàng, lô hàng.`,
  },
  // Lưu ý kỹ thuật do chủ xưởng dặn (D229): trợ lý Zalo tự nhắc kèm ảnh kết quả khi logo hoặc chất liệu dính lưu ý.
  {
    title: "Decal chân đen: khắc mảng lớn dễ ám muội, làm bẩn sản phẩm sáng màu",
    category: "luu-y-ky-thuat",
    visibility: "PUBLIC",
    roles: SALE_AND_DRAFT,
    tags: ["chân đen", "mặt sau đen", "ám muội", "muội đen", "bẩn áo", "áo sáng màu", "sản phẩm sáng màu", "khắc mảng lớn", "khắc nét to", "đề can nền đen", "in UV", "phun UV", "decal", "khắc laser"],
    priority: 70,
    body: `Áp dụng cho decal chân đen (mặt sau, tức lớp chân, màu đen) khi làm bằng khắc laser.
- Khắc quá nhiều, khắc nét to hay khắc mảng lớn trên decal chân đen thì sinh muội đen (ám muội). Khi đưa lên sản phẩm sáng màu, muội làm bẩn sản phẩm.
- Chỉ khắc nét mỏng, chi tiết nhỏ thì ổn.
- Logo phải khắc nét lớn, mảng to trên decal chân đen: báo trước rủi ro ám muội, nhất là khi sản phẩm sáng màu, và nêu hai phương án thay thế dưới đây.
Phương án 1: cắt decal rồi ép lên đề can nền đen thay cho việc khắc mảng lớn. Giải quyết được ám muội, nhưng logo thành phẩm dày hơn và chi phí sản xuất cao hơn.
Phương án 2: phun hoặc in UV lên mặt phẳng decal. Chi phí sản xuất cũng tăng, và phần in là một lớp nổi trên mặt decal, không chìm xuống như nét khắc.`,
  },
];
