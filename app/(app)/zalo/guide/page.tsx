import type { Metadata } from "next";
import Link from "next/link";
import { BarChart3Icon, CalculatorIcon, CalendarHeartIcon, ImageIcon, InboxIcon, KeyRoundIcon, PlugIcon, SettingsIcon, UsersRoundIcon, type LucideIcon } from "lucide-react";
import { Figure } from "@/components/guide/figure";
import { B, Cmd, GuideTable, Note, Section, Split, Steps } from "@/components/guide/ui";
import { ChatImages, Tag, ZaloChat } from "@/components/guide/zalo-chat";
import { requireUser } from "@/lib/auth/dal";
import { BOT_ACCESS_DESC, BOT_ACCESS_LABELS, BOT_ACCESS_LEVELS } from "@/lib/zalo/access";
import { BOT_ROLE_DESC, BOT_ROLE_LABEL, BOT_ROLES } from "@/lib/zalo/bot-roles";
import { CAPTION_PLACEHOLDERS } from "@/lib/zalo/caption";
import { COMMAND_INFO, TOGGLEABLE_COMMANDS } from "@/lib/zalo/commands";
import { ZALO_BASIC_LIMITS } from "@/lib/zalo/limits";
import { GuideToc, type GuideTocItem } from "./guide-toc";

export const metadata: Metadata = { title: "Hướng dẫn Zalo" };

/**
 * Hướng dẫn Zalo trong ứng dụng, viết theo việc cần làm: mỗi việc vài bước, mỗi bước có ảnh chụp hoặc hình chat minh họa.
 * Phần tra cứu dài (quyền, lệnh, giới hạn, sự cố) gập lại ở cuối. Ảnh dùng chung thư mục với hai trang hướng dẫn công khai
 * (public/huong-dan/anh, xem lib/guide/images.ts): ảnh ở đó AI CŨNG TẢI ĐƯỢC, phải che token, mã ghép nối, email trước.
 */

type Task = {
  id: string;
  title: string;
  desc: string;
  icon: LucideIcon;
  admin?: boolean;
};

const TASKS: Task[] = [
  {
    id: "ghep-noi",
    title: "Ghép nối Zalo của tôi",
    desc: "Làm một lần để bot nhận lệnh của bạn.",
    icon: KeyRoundIcon,
  },
  {
    id: "tag-bot",
    title: "Nhờ bot làm ảnh trong nhóm khách",
    desc: "Tag bot, nói việc, bot gửi ảnh vào nhóm.",
    icon: ImageIcon,
  },
  {
    id: "tinh-gia",
    title: "Tính giá qua bot",
    desc: "Hỏi giá theo số trên ảnh catalog.",
    icon: CalculatorIcon,
  },
  {
    id: "cham-soc",
    title: "Lên và đăng kịch bản chăm sóc",
    desc: "AI soạn bài cho nhóm, bạn duyệt rồi đăng.",
    icon: CalendarHeartIcon,
  },
  {
    id: "hieu-qua",
    title: "Xem bài nào khách hay phản hồi",
    desc: "Tab Hiệu quả của từng nhóm.",
    icon: BarChart3Icon,
  },
  {
    id: "hop-thu",
    title: "Trả lời khách ở Hộp thư",
    desc: "Xem tin khách nhắn bot, trả lời trên web.",
    icon: InboxIcon,
  },
  {
    id: "ket-noi",
    title: "Kết nối bot Zalo",
    desc: "Tự tạo bot trên điện thoại, dán token vào web.",
    icon: PlugIcon,
  },
  {
    id: "nhom",
    title: "Thêm bot vào nhóm khách",
    desc: "Mời bot, đặt tên nhóm, gửi tin thử.",
    icon: UsersRoundIcon,
  },
  {
    id: "cai-dat",
    title: "Bật và chỉnh các chức năng",
    desc: "Cài đặt chung của Zalo: công tắc, nhân viên, chăm sóc.",
    icon: SettingsIcon,
    admin: true,
  },
];

function TaskGrid({ tasks }: { tasks: Task[] }) {
  return (
    <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      {tasks.map((t) => (
        <li key={t.id}>
          <a href={`#${t.id}`} className="group flex h-full items-start gap-3 rounded-2xl border bg-card p-4 transition-colors hover:border-primary hover:bg-primary/5">
            <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
              <t.icon className="size-5" />
            </span>
            <span className="min-w-0">
              <span className="flex flex-wrap items-center gap-2 font-medium group-hover:text-primary">
                {t.title}
                {t.admin && <span className="rounded-full bg-neutral-900 px-2 py-0.5 text-[10px] font-semibold text-white">Quản trị viên</span>}
              </span>
              <span className="text-sm text-muted-foreground">{t.desc}</span>
            </span>
          </a>
        </li>
      ))}
    </ul>
  );
}

/** Khối tra cứu gập lại: đọc khi cần. */
function More({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <details className="group rounded-xl border border-neutral-200 bg-neutral-50 px-4 py-3 text-[15px] leading-7 text-neutral-700">
      <summary className="cursor-pointer list-none font-semibold text-neutral-900 [&::-webkit-details-marker]:hidden">
        <span className="mr-2 inline-block transition-transform group-open:rotate-90">›</span>
        {title}
      </summary>
      <div className="mt-3 space-y-3 border-t border-neutral-200 pt-3">{children}</div>
    </details>
  );
}

export default async function ZaloGuidePage() {
  const user = await requireUser();
  const admin = user.role === "ADMIN";
  const tasks = TASKS.filter((t) => admin || !t.admin);
  // chỉ đưa dữ liệu thường sang mục lục (component máy khách), không đưa icon
  const toc: GuideTocItem[] = [...tasks.map((t) => ({ id: t.id, label: t.title, admin: t.admin })), { id: "tra-cuu", label: "Tra cứu thêm", extra: true }];
  let n = 0;

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold">Hướng dẫn Zalo</h1>
        <p className="max-w-3xl text-muted-foreground">
          Bot Zalo là trợ lý của nhân viên: bạn nhắn bot trong Zalo, bot làm việc trên hệ thống rồi gửi kết quả về đúng cuộc chat. Bot không tự nói chuyện với khách. Chọn việc
          bạn cần làm để xem từng bước.
        </p>
      </div>

      <div className="grid items-start gap-6 xl:grid-cols-[15rem_minmax(0,1fr)]">
        {/* mục lục dính bên trái: cuộn tới đâu đi theo tới đó; màn hình hẹp thì dùng các ô việc cần làm ở đầu trang */}
        <aside className="hidden self-stretch xl:block">
          <GuideToc items={toc} />
        </aside>

        <div className="flex min-w-0 flex-col gap-6">
          {/* màn hình rộng đã có mục lục bên trái nên ẩn các ô việc cần làm cho khỏi lặp */}
          <div className="xl:hidden">
            <TaskGrid tasks={tasks} />
          </div>

          {/* thanh đầu trang dính cao 3,5rem: bấm tới mục nào thì chừa chỗ để tiêu đề mục không bị che */}
          <article className="space-y-12 rounded-3xl border bg-white px-5 py-8 shadow-sm sm:px-9 sm:py-10 [&_section]:scroll-mt-20">
            <Section id="ghep-noi" n={++n} title="Ghép nối Zalo của bạn" lead="Làm một lần cho mỗi bot. Chưa ghép nối thì bot không nhận lệnh của bạn.">
              <Split>
                <div className="space-y-4">
                  <Steps>
                    <li>
                      Bấm tên mình ở góc phải màn hình, chọn <B>Tài khoản và mật khẩu</B>, xem mục <B>Dùng hệ thống qua Zalo</B>.
                    </li>
                    <li>
                      Bấm <B>Chép</B> để lấy dòng lệnh có mã 6 số của riêng bạn, ví dụ <Cmd>/ghepnoi 482913</Cmd>.
                    </li>
                    <li>
                      Mở Zalo, vào chat <B>riêng</B> với bot của xưởng, dán và gửi. Bot báo đã ghép nối là dùng được ngay.
                    </li>
                  </Steps>
                  <Note tone="danger" title="Giữ kín mã.">
                    Ai có mã là ra lệnh cho bot dưới tên bạn. Không gửi mã vào nhóm; nghi lộ thì bấm <B>Đổi mã</B>.
                  </Note>
                </div>
                <Figure
                  size="phone"
                  name="ghepnoi_zalo"
                  caption="Chat riêng với bot: gửi lệnh ghép nối, bot báo đã ghép nối (mã đã che)."
                  need="ảnh Zalo: chat riêng với bot, tin /ghepnoi và câu bot trả lời (che mã)"
                  fallback={
                    <ZaloChat
                      title="Bot Trường Minh"
                      sub="Chat riêng với bot"
                      caption="Minh họa: gửi lệnh ghép nối trong chat riêng với bot."
                      messages={[
                        { from: "me", who: "Bạn", body: "/ghepnoi 482913" },
                        {
                          from: "bot",
                          who: "Bot Trường Minh",
                          body: "Đã ghép nối Zalo này với tài khoản Nguyễn Thu Lan (Sale).",
                        },
                      ]}
                    />
                  }
                />
              </Split>
              <Figure
                name="maghepnoicanhan"
                caption="Trang Tài khoản của tôi, mục Dùng hệ thống qua Zalo: dòng lệnh ghép nối, nút Chép và Đổi mã (mã và email đã che)."
                need="Trang Tài khoản của tôi, mục Dùng hệ thống qua Zalo (che mã)"
              />
            </Section>

            <Section
              id="tag-bot"
              n={++n}
              title="Nhờ bot làm ảnh trong nhóm khách"
              lead="Tag bot rồi nói việc bằng lời thường, không cần nhớ cú pháp. Bot hỏi lại khi thiếu thông tin."
            >
              <Split>
                <div className="space-y-4">
                  <Steps>
                    <li>
                      Trong nhóm khách, gõ <Cmd>@</Cmd> chọn bot, rồi nói việc: <Cmd>@Bot làm catalog cho logo này</Cmd> (gửi kèm ảnh logo) hoặc{" "}
                      <Cmd>@Bot tạo ảnh cho khách Cà phê Gió theo mẫu khách từng ưng</Cmd>.
                    </li>
                    <li>
                      Bot nêu đề xuất: khách nào, chất liệu nào, mấy ảnh, tốn mấy lượt. Đọc kỹ rồi nhắn <Cmd>ok</Cmd>, hoặc nói cần đổi gì, hoặc <Cmd>thôi</Cmd>.
                    </li>
                    <li>
                      Bot gửi ảnh về đúng nhóm đó sau khoảng 1-3 phút. Muốn làm thiết kế từ catalog: <Cmd>@Bot ảnh 2 số 3 và 5 làm móc khóa</Cmd> (số in trên ảnh).
                    </li>
                  </Steps>
                  <Note tone="info" title="Trong nhóm có khách đọc.">
                    Bot chỉ tra khách khi bạn gõ đúng tên khách hoặc thương hiệu, và không nhắc tới khách khác. Muốn tra gần đúng thì nhắn riêng cho bot.
                  </Note>
                  <Note tone="info" title="Nhóm của Zalo cá nhân: ai trong nhóm cũng ra lệnh được.">
                    Trong nhóm đã bật trợ lý của một tài khoản Zalo cá nhân, không cần ghép nối: ai tag tài khoản đó cũng giao việc được. Cả nhóm chung một mạch việc, nên người sau cứ nói tiếp việc của
                    người trước (ví dụ <Cmd>làm tiếp mẫu 3</Cmd>), trợ lý làm lần lượt từng lệnh và theo lời mới nhất khi hai người nói trái nhau. Tag kèm <Cmd>/reset</Cmd> để bỏ việc đang dở. Người chưa
                    ghép nối được làm tới đâu và được tạo bao nhiêu ảnh mỗi ngày do quản trị viên đặt ở Kết nối &gt; Zalo &gt; Cài đặt chung &gt; Trợ lý AI.
                  </Note>
                  <Note tone="info" title="Nhóm của Zalo cá nhân: trợ lý nhớ chuyện cũ.">
                    Trả lời (reply) vào tin của trợ lý thì không cần tag. Trợ lý tự ghi nhớ gu của khách, điều đã chốt, việc còn dở; hỏi lại được như <Cmd>hôm trước mình chốt mẫu nào</Cmd>, hoặc dặn{" "}
                    <Cmd>nhớ giúp là khách chỉ thích màu vàng đồng</Cmd>. Xem, sửa, xóa ở <Link href="/zalo/memory" className="underline">Zalo &gt; Trí nhớ nhóm</Link>; trong nhóm không xóa được.
                  </Note>
                  <Note tone="info" title="Nhóm khách: xem chân dung khách trước khi tư vấn.">
                    Ở <Link href="/zalo/memory" className="underline">Zalo &gt; Trí nhớ nhóm</Link>, mỗi nhóm khách có phần Chân dung khách: họ là ai, gu thế nào, sắp cần gì, nên làm gì tiếp. Mỗi ý ghi rõ khách nói hay AI đoán và có căn cứ để
                    kiểm lại. Ý đúng thì bấm dấu tích để giữ, ý sai thì bỏ, AI sẽ không viết lại. Mục về giá và gợi ý cho nhân viên chỉ hiện trên web.
                  </Note>
                  <Note tone="info" title="Nhóm bật trò chuyện tự nhiên (thử nghiệm).">
                    Quản trị viên bật cho từng nhóm ở Kết nối &gt; Zalo &gt; Zalo cá nhân &gt; Quản lý nhóm. Trong nhóm đó cứ nói chuyện bình thường, không cần đúng mẫu câu: hỏi ý kiến, nhờ xem ảnh, nhờ vài việc trong một tin.
                    Vẫn phải tag hoặc trả lời tin của trợ lý, và giá luôn lấy từ bảng giá của xưởng.
                  </Note>
                </div>
                <Figure
                  name="zalo-tag-bot-nhom"
                  caption="Tag bot giao việc trong nhóm khách."
                  need="ảnh Zalo: tag bot trong nhóm, bot nhận việc, bot gửi ảnh"
                  fallback={
                    <ZaloChat
                      title="Nhóm Cà phê Gió"
                      sub="Nhóm khách · có bot của xưởng"
                      caption="Minh họa: tag bot giao việc trong nhóm khách. Câu chữ thật của bot có thể khác."
                      messages={[
                        {
                          from: "me",
                          who: "Lan (sale)",
                          body: (
                            <>
                              <Tag>@Bot Trường Minh</Tag> tạo ảnh cho khách Cà phê Gió theo mẫu khách từng ưng
                            </>
                          ),
                        },
                        {
                          from: "bot",
                          who: "Bot Trường Minh",
                          body: "Dạ em nhận rồi ạ. Em đang làm 2 ảnh thiết kế bằng chất liệu khách đã chốt lần trước, xong em gửi lại ngay đây.",
                        },
                        {
                          from: "bot",
                          who: "Bot Trường Minh",
                          body: (
                            <>
                              Xong rồi ạ, em gửi 2 ảnh thiết kế.
                              <ChatImages labels={["Ảnh 1", "Ảnh 2"]} />
                            </>
                          ),
                        },
                      ]}
                    />
                  }
                />
              </Split>
              <More title="Các câu hay dùng khác">
                <GuideTable
                  head={["Bạn muốn", "Nhắn"]}
                  widths={["w-[38%]"]}
                  firstBold={false}
                  rows={[
                    ["Làm catalog cho khách đã có", <Cmd key="c">@Bot làm catalog cho Cà phê Gió</Cmd>],
                    ["Lưu logo khách gửi để dùng sau (chưa làm catalog)", <Cmd key="c">@Bot lưu lại các logo này</Cmd>],
                    ["Hỏi mẫu trong ảnh đã làm chưa (không tốn lượt)", <Cmd key="c">@Bot mẫu này có catalog chưa?</Cmd>],
                    ["Thiết kế theo mã chất liệu", <Cmd key="c">@Bot làm bảng tên cho Cà phê Gió bằng ZY-12 và SU-BAC</Cmd>],
                    ["Gửi lại mẫu cũ (không tốn lượt)", <Cmd key="c">@Bot gửi lại mẫu thiết kế lần trước của Cà phê Gió</Cmd>],
                    ["Xem khách từng làm gì", <Cmd key="c">@Bot khách Cà phê Gió từng làm gì?</Cmd>],
                    ["Xem thông tin một chất liệu", <Cmd key="c">@Bot chất liệu ZY-12 dày bao nhiêu?</Cmd>],
                    ["Hỏi kỹ thuật", <Cmd key="c">@Bot mẫu dày 0.3 mm khắc được không?</Cmd>],
                    [
                      "Hỏi tiến độ, hạn mức",
                      <>
                        <Cmd>@Bot xong chưa?</Cmd> <Cmd>@Bot còn bao nhiêu lượt?</Cmd>
                      </>,
                    ],
                  ]}
                />
                <p>
                  Mặc định mỗi chất liệu 2 phương án (tối đa 4), mỗi lần tối đa 10 chất liệu; bot nhận việc là làm luôn rồi báo lại, dù tạo bao nhiêu ảnh (chỉ hỏi xác nhận khi ảnh dùng đã gửi từ lâu, hoặc việc bot tự suy ra sẽ gửi sang nhóm khác). Đề xuất để quá 30 phút tự hết hiệu lực.
                  Bot nhớ mạch trò chuyện khoảng 2 giờ; thấy bot hiểu lẫn chuyện cũ thì nhắn riêng cho bot <Cmd>/reset</Cmd>.
                </p>
              </More>
            </Section>

            <Section id="tinh-gia" n={++n} title="Tính giá qua bot" lead="Dùng đúng bộ tính giá của mục Báo giá sản xuất, không tốn lượt tạo ảnh.">
              <Split>
                <div className="space-y-4">
                  <Steps>
                    <li>
                      Sau khi bot gửi catalog, hỏi theo số trên ảnh: <Cmd>@Bot tính giá hình 1 số 3, logo rộng 5 cm, 1000 cái</Cmd>. Chỉ cần bề ngang hoặc chiều cao, bot tự tính
                      chiều còn lại.
                    </li>
                    <li>
                      Vừa thiết kế xong thì khỏi nhắc chất liệu: <Cmd>@Bot tính giá mẫu vừa thiết kế, logo rộng 5 cm</Cmd>.
                    </li>
                    <li>
                      Muốn giữ lại: nhắn <Cmd>lưu báo giá</Cmd>, bot lưu thành báo giá nháp dưới tên bạn.
                    </li>
                  </Steps>
                  <Note tone="info" title="Trong nhóm, bot chỉ gửi phần khách được xem:">
                    số lượng, đơn giá, thành tiền. Nhắn riêng cho bot thì có thêm tiền vật liệu và phí từng công đoạn.
                  </Note>
                </div>
                <ZaloChat
                  title="Nhóm Cà phê Gió"
                  sub="Nhóm khách · có bot của xưởng"
                  caption="Minh họa: hỏi giá theo số trên ảnh catalog. Con số là ví dụ."
                  messages={[
                    {
                      from: "me",
                      who: "Lan (sale)",
                      body: (
                        <>
                          <Tag>@Bot Trường Minh</Tag> tính giá hình 1 số 3, logo rộng 5 cm
                        </>
                      ),
                    },
                    {
                      from: "bot",
                      who: "Bot Trường Minh",
                      body: "Giá tạm tính số 3 (logo 5 × 3,2 cm): 500 cái 4.200đ/cái · 1.000 cái 3.600đ/cái · 2.000 cái 3.100đ/cái.",
                    },
                    { from: "me", who: "Lan (sale)", body: "lưu báo giá" },
                    {
                      from: "bot",
                      who: "Bot Trường Minh",
                      body: "Đã lưu báo giá nháp cho Cà phê Gió.",
                    },
                  ]}
                />
              </Split>
            </Section>

            <Section id="cham-soc" n={++n} title="Lên và đăng kịch bản chăm sóc nhóm" lead="AI soạn sẵn bài cho từng nhóm theo lịch hệ thống tự chỉnh. Bạn xem, sửa rồi đăng.">
              <Steps>
                <li>
                  Mở menu <B>Zalo › Kịch bản chăm sóc</B>. Cột trái là các nhóm: chấm xanh là đang chăm sóc, kèm số bài chờ và số bài lỗi. Bấm một nhóm để mở.
                </li>
                <li>
                  Lần đầu: sang tab <B>Thiết lập nhóm</B>, viết <B>mô tả nhóm</B> (khách là ai, hay đặt gì, thích giọng văn nào), chọn cách xếp lịch (hệ thống tự chỉnh theo phản hồi, hoặc giờ cố định bạn đặt), bấm Lưu, rồi bật công
                  tắc <B>Đang chăm sóc</B>.
                </li>
                <li>
                  Bấm <B>AI lên kịch bản</B>. Bài hiện ở tab <B>Lịch đăng</B> theo từng ngày, trông như tin nhắn sẽ hiện trong nhóm.
                </li>
                <li>
                  Hệ thống tự đo và tự học: mỗi bài đăng đủ 24 giờ được ghi lại số phản hồi. Từ đó hệ thống tự dời giờ đăng sang khung nhóm hay phản hồi, đăng thưa lại khi nhóm ít
                  phản hồi, và sau khoảng 6 bài thì tự rút vài <B>bài học của nhóm</B> để AI viết sát hơn. Xem ở tab <B>Thiết lập nhóm</B> (Lịch đang áp dụng, Bài học hệ thống tự rút)
                  và tab <B>Hiệu quả</B>.
                </li>
                <li>
                  Bài nào cần sửa thì bấm <B>Sửa</B>: đổi chữ, giờ đăng, chọn ảnh. Bài ổn thì bấm <B>Đăng ngay</B>, hoặc để máy chủ tự đăng đúng giờ nếu quản trị viên đã bật.
                </li>
              </Steps>
              <Figure
                name="zalo-care-lich-dang"
                caption="Kịch bản chăm sóc: (1) danh sách nhóm, (2) nút AI lên kịch bản, (3) bài xem trước như tin Zalo, (4) nút Sửa và Đăng ngay."
                need="Trang Kịch bản chăm sóc, đã chọn một nhóm có bài ở tab Lịch đăng"
              />
              <Split>
                <Figure
                  name="zalo-care-sua-bai"
                  caption="Hộp Sửa bài: ngày giờ, nội dung, ảnh đính kèm. Bài sửa tay được giữ khi AI lên lại kịch bản."
                  need="Hộp thoại Sửa bài của Kịch bản chăm sóc"
                />
                <Figure name="zalo-care-thiet-lap" caption="Tab Thiết lập nhóm: mô tả nhóm cho AI, cách xếp lịch đăng, lịch đang áp dụng và bài học hệ thống tự rút." need="Tab Thiết lập nhóm của Kịch bản chăm sóc" />
              </Split>
              <Note title="Ảnh cho bài.">
                AI lấy ảnh từ kho{" "}
                <Link href="/pinterest" className="underline underline-offset-4">
                  Mẫu Pinterest
                </Link>{" "}
                (mẫu nhóm đó chưa nhận) và Thư viện ảnh, video. Ảnh xưởng đã tạo cho khách chỉ dùng khi bạn bật trong <B>Tùy chọn</B> trước khi bấm lên kịch bản, hoặc tự chọn cho
                từng bài.
              </Note>
              <More title="Nhóm của Zalo cá nhân, duyệt bài và bài mang logo khách">
                <Steps>
                  <li>
                    Nhóm của Zalo cá nhân đang bật trợ lý ở chế độ <B>Có khách</B> tự hiện trong danh sách nhóm, có chữ <B>cá nhân</B>. Bài được đăng bằng chính tài khoản Zalo đó. Muốn chăm sóc nhóm nào thì bật công tắc <B>Đang chăm sóc</B> của nhóm đó.
                  </li>
                  <li>
                    Ở tab <B>Thiết lập nhóm</B> chọn <B>Tần suất đăng</B>. Nhóm cá nhân mặc định 2 bài mỗi tuần: đăng tự động quá dày bằng tài khoản cá nhân dễ bị Zalo để ý hoặc khóa.
                  </li>
                  <li>
                    Bật <B>Duyệt trước khi đăng</B> (mặc định bật với nhóm cá nhân): bài chỉ tự đăng sau khi bấm <B>Duyệt</B> hoặc nhắn <Cmd>duyệt B1 B3</Cmd>. Quá giờ 6 tiếng chưa duyệt thì bài bị bỏ. Sửa chữ hay ảnh thì phải duyệt lại.
                  </li>
                  <li>
                    Bật <B>Bài mang logo khách</B>: mỗi tuần một bài kèm ảnh dựng thử logo mới nhất trong thư mục khách của nhóm, theo một mẫu Pinterest. Ảnh dựng lúc lên kịch bản để bạn xem trước khi duyệt; mỗi ảnh tốn một lượt tạo ảnh.
                  </li>
                </Steps>
              </More>
              <More title="Ra lệnh kịch bản chăm sóc qua Zalo (nhắn riêng cho bot, hoặc trong nhóm nội bộ)">
                <GuideTable
                  head={["Bạn muốn", "Nhắn cho bot"]}
                  widths={["w-[34%]"]}
                  firstBold={false}
                  rows={[
                    ["Lên kịch bản", <Cmd key="c">lên kịch bản nhóm Cà phê Gió 2 ngày, chủ đề Giáng sinh, giọng vui vẻ</Cmd>],
                    ["Sửa bằng lời", <Cmd key="c">sửa B2 ngắn gọn hơn, thêm lời mời nhắn xưởng</Cmd>],
                    [
                      "Dời lịch",
                      <>
                        <Cmd>đổi B3 sang 8 giờ tối</Cmd> <Cmd>dời B3 sang thứ 6</Cmd>
                      </>,
                    ],
                    ["Thêm, bỏ bài", <Cmd key="c">thêm bài thông báo nghỉ Tết, đăng 9h sáng 31/12 · bỏ B4</Cmd>],
                    [
                      "Duyệt bài",
                      <>
                        <Cmd>duyệt B1 B3</Cmd> <Cmd>duyệt hết bài nhóm Gió</Cmd> <Cmd>bỏ duyệt B1</Cmd>
                      </>,
                    ],
                    ["Đăng ngay (bot hỏi lại trước khi đăng)", <Cmd key="c">đăng B1 ngay</Cmd>],
                    ["Xem lại", <Cmd key="c">xem kịch bản nhóm Gió</Cmd>],
                    ["Xem một bài kèm ảnh", <Cmd key="c">xem B2</Cmd>],
                  ]}
                />
                <p>Không nhắn việc kịch bản trong nhóm khách, để khách không thấy bản nháp. Bài lên qua Zalo và trên web là một: sửa ở đâu cũng thấy ở kia.</p>
              </More>
            </Section>

            <Section id="hieu-qua" n={++n} title="Xem bài nào khách hay phản hồi" lead="Tab Hiệu quả của từng nhóm, tính trong 30 ngày gần nhất.">
              <Split>
                <div className="space-y-4">
                  <Steps>
                    <li>
                      Ở Kịch bản chăm sóc, chọn nhóm rồi mở tab <B>Hiệu quả</B>.
                    </li>
                    <li>Xem tỉ lệ bài có khách phản hồi, chia theo loại bài (mẹo, mẫu mới, dịp lễ, hỏi ý kiến...), buổi đăng và dạng bài (chữ, ảnh, video).</li>
                    <li>Bài đã đăng ở tab Lịch đăng cũng ghi số phản hồi ngay dưới bài.</li>
                  </Steps>
                  <Note tone="info" title="Phản hồi được tính thế nào?">
                    Là tin khách trả lời bài của bot hoặc tag bot trong 24 giờ sau khi đăng (Zalo chỉ cho bot thấy những tin này). Tin của nhân viên không tính. Lần lên kịch bản
                    sau, AI tự ưu tiên kiểu bài nhóm hay phản hồi.
                  </Note>
                </div>
                <Figure
                  name="zalo-care-hieu-qua"
                  caption="Tab Hiệu quả: tỉ lệ bài có phản hồi theo loại bài, buổi đăng, dạng bài, và các bài được phản hồi nhiều nhất."
                  need="Tab Hiệu quả của Kịch bản chăm sóc, có số liệu"
                />
              </Split>
            </Section>

            <Section id="hop-thu" n={++n} title="Trả lời khách ở Hộp thư" lead="Khách nhắn bot thì tin hiện ở đây; bot không tự trả lời khách.">
              <Split>
                <Steps>
                  <li>
                    Mở menu <B>Zalo › Hộp thư Zalo</B>. Hội thoại có tin mới nổi lên trên.
                  </li>
                  <li>
                    Hàng nút trên cùng, phía trên khung hộp thư, để chọn xem tin của tất cả, của bot hay của từng tài khoản Zalo cá nhân. Trong danh sách có ô tìm và các mục Chưa đọc, Chờ người, Đã chặn. Với Zalo cá nhân, chỉ nhóm đã bật trợ lý mới được lưu tin và ảnh nên chỉ các nhóm đó hiện ở đây; nhóm chưa bật chỉ có tên trong danh sách nhóm ở Kết nối › Zalo, chat riêng không được lưu.
                  </li>
                  <li>
                    Bấm vào hội thoại, gõ trả lời rồi nhấn <B>Enter</B> để gửi (<B>Shift+Enter</B> xuống dòng; trên điện thoại bấm nút gửi). Hoặc bấm AI soạn để có bản nháp rồi sửa.
                  </li>
                  <li>Ảnh một người gửi liền nhau hiện gọn thành album; bấm vào một ảnh rồi dùng nút hoặc phím mũi tên để lật xem cả loạt.</li>
                  <li>
                    Gửi ảnh bằng các nút biểu tượng trên ô soạn (rê chuột vào để xem tên): <B>ảnh mẫu đã tạo</B> (chọn phiên rồi gửi từng ảnh, PDF hoặc ZIP), <B>ảnh chất liệu</B>, <B>mẫu Pinterest</B> và <B>ảnh từ máy</B>.
                  </li>
                  <li>
                    Ảnh chất liệu, mẫu Pinterest và ảnh từ máy nằm chờ trên ô soạn: xem lại, bỏ tấm không cần, gõ thêm lời nhắn nếu muốn rồi bấm gửi. Ảnh chất liệu gửi kèm mã và tên để khách chọn.
                  </li>
                  <li>Bảng bên phải cho xem lại mọi ảnh trong hội thoại, chặn, và với nhóm Zalo cá nhân thì mở thư mục khách, kịch bản chăm sóc. Quản trị viên bấm <B>Thiết lập nhóm</B> để chỉnh ngay tại chỗ.</li>
                </Steps>
                <Figure name="zalo-hop-thu" caption="Hộp thư Zalo: danh sách hội thoại, khung chat và bảng thông tin." need="Trang Hộp thư Zalo, đã mở một hội thoại" />
              </Split>
            </Section>

            {/* Ai được dùng bot cũng tự kết nối bot của mình (D150); quản trị viên thấy và khóa được mọi bot */}
            <>
              <>
                <Section id="ket-noi" n={++n} title="Kết nối bot Zalo" lead="Ai được dùng bot cũng tự thêm bot của mình, không cần qua quản lý. Mỗi bot làm một lần; thêm được nhiều bot.">
                  <Steps>
                    <li>
                      Trên điện thoại, mở Zalo, tìm <B>Zalo Bot Creator</B>, tạo bot và lấy <B>token</B> trong tin báo tạo bot thành công.
                    </li>
                    <li>
                      Trên web vào{" "}
                      <Link href="/admin/connections/zalo" className="underline underline-offset-4">
                        Zalo › Bot Zalo
                      </Link>
                      , bấm <B>Thêm bot</B>, gõ đúng <B>tên bot đang hiện trên Zalo</B>, dán token, bấm Kiểm tra và thêm. Hệ thống mở trang riêng của bot.
                    </li>
                    <li>
                      Trên trang của bot, làm theo khung <B>Các bước để bot chạy</B>: bước nào chưa xong thì có nút hoặc dòng lệnh ngay tại đó (đăng ký webhook, ghép nối, thêm vào nhóm).
                    </li>
                    <li>
                      Ghép nối: chép dòng lệnh <Cmd>/ghepnoi</Cmd> kèm mã của bạn, dán vào chat <B>riêng</B> với bot rồi gửi. Người khác muốn dùng bot này thì gửi dòng lệnh với mã của họ.
                    </li>
                    {admin && (
                      <li>
                        Quản trị viên: công tắc <B>Bật Zalo</B> của cả xưởng nằm ở{" "}
                        <Link href="/admin/connections/zalo/settings" className="underline underline-offset-4">
                          Kết nối › Zalo › Cài đặt chung
                        </Link>
                        . Bạn thấy bot của mọi nhân viên; tắt bot của ai là vô hiệu hóa, người đó không tự bật lại được.
                      </li>
                    )}
                  </Steps>
                  <div className="grid items-start gap-5 sm:grid-cols-3">
                    <Figure size="phone" name="timungdungzalobot" caption="1. Tìm “zalo bot creator” trong Zalo." need="Ảnh điện thoại: tìm Zalo Bot Creator" />
                    <Figure size="phone" name="taozalobot" caption="2. Bấm Tạo tài khoản Zalo Bot." need="Ảnh điện thoại: danh sách bot trong Zalo Bot Creator" />
                    <Figure size="phone" name="tokenbot" caption="3. Tin báo tạo bot xong, có token (đã che)." need="Ảnh điện thoại: tin Khởi tạo Bot thành công (che token)" />
                  </div>
                  <Split>
                    <Figure name="themzalobot" caption="Bot Zalo: nút Thêm bot, mỗi bot một thẻ có tình trạng và hạn mức." need="Trang Hệ thống > Kết nối > Zalo" />
                    <Figure size="dialog" name="dienthongtinzalobot" caption="Hộp Thêm bot Zalo: tên bot trên Zalo, token, nút Kiểm tra và thêm." need="Hộp thoại Thêm bot Zalo" />
                  </Split>
                </Section>

                <Section id="nhom" n={++n} title="Thêm bot vào nhóm khách" lead="Bot chỉ thấy nhóm sau khi có người tag bot hoặc trả lời tin của bot trong nhóm.">
                  <Steps>
                    <li>Trong Zalo Bot Creator, mở bot, lấy link của bot rồi gửi vào nhóm. Trưởng nhóm bấm link và xác nhận thêm bot.</li>
                    <li>Nhờ một người đã ghép nối tag bot một lần trong nhóm. Nhóm hiện ở phần Nhóm của bot (trên trang của bot đó) với tên tạm “Nhóm mới (...)”.</li>
                    <li>
                      Đặt tên nhóm (bot lấy làm tên khách khi nhân viên tag bot), bấm <B>Gửi tin thử</B> để chắc bot gửi được.
                    </li>
                  </Steps>
                  <Figure name="zalo-caidat-nhom" caption="Phần Nhóm của bot: bảng nhóm, ô tên nhóm, nút Gửi tin thử." need="Trang của một bot, phần Nhóm của bot" />
                  <More title="Chữ đi kèm mỗi ảnh gửi vào nhóm">
                    <p>Soạn ở ô “Chữ đi kèm mỗi ảnh”; hệ thống tự điền các chỗ trống, dòng nào không có thông tin thì tự bỏ:</p>
                    <ul className="list-disc space-y-1 pl-5">
                      {CAPTION_PLACEHOLDERS.map((p) => (
                        <li key={p.key}>
                          <Cmd>{p.key}</Cmd>: {p.desc}
                        </li>
                      ))}
                    </ul>
                    <p>Ảnh gửi lần lượt từng tấm, mặc định nghỉ 600 mili giây; hay gặp lỗi 429 thì tăng lên 1000-1500.</p>
                  </More>
                </Section>

              </>
              {admin && (
                <Section id="cai-dat" n={++n} title="Bật và chỉnh các chức năng" lead="Mọi công tắc dùng chung cho cả xưởng nằm ở Kết nối › Zalo › Cài đặt chung.">
                  <Figure
                    name="zalo-caidat-tong-quan"
                    caption="Kết nối › Zalo › Cài đặt chung: công tắc tổng ở trên cùng, bên dưới là công tắc từng chức năng, bấm Cấu hình để chỉnh chi tiết."
                    need="Trang Kết nối > Zalo > Cài đặt chung"
                  />
                  <Split>
                    <div className="space-y-3">
                      <p>
                        <B>Nhân viên và quyền</B>: mã ghép nối của từng người và quyền dùng bot. Bấm <B>Chép hướng dẫn</B> để gửi cho nhân viên.
                      </p>
                      <p>
                        <B>Chăm sóc nhóm</B>: bật kịch bản chăm sóc, chọn thành phố để AI xem thời tiết, số ngày lên kịch bản mỗi lần, và tự đăng đúng giờ (cần cài lịch chạy trên
                        VPS theo README).
                      </p>
                    </div>
                    <Figure name="zalo-caidat-cham-soc" caption="Kết nối › Zalo › Cài đặt chung › Chăm sóc nhóm: công tắc, thành phố, số ngày." need="Trang Kết nối > Zalo > Cài đặt chung > Chăm sóc nhóm" />
                  </Split>
                  <Figure
                    name="laymaghepnoi"
                    caption="Kết nối › Zalo › Nhân viên và quyền: chọn Quyền dùng bot, bấm Chép hướng dẫn (mã và email đã che)."
                    need="Trang Kết nối > Zalo > Nhân viên và quyền (che mã)"
                  />
                </Section>
              )}
            </>

            <section id="tra-cuu" className="scroll-mt-6 space-y-3 border-t border-neutral-200 pt-10">
              <h2 className="text-xl font-semibold tracking-tight text-neutral-950">Tra cứu thêm</h2>
              <More title="Quyền dùng bot của từng người">
                <ul className="list-disc space-y-1 pl-5">
                  {BOT_ACCESS_LEVELS.map((a) => (
                    <li key={a}>
                      <B>{BOT_ACCESS_LABELS[a]}</B>: {BOT_ACCESS_DESC[a]}
                    </li>
                  ))}
                </ul>
                <p>Ngoài mức này, bot làm việc đúng như chính bạn thao tác trên web: sale chỉ làm cho khách mình phụ trách, ảnh tạo qua bot tính vào hạn mức ngày của bạn.</p>
              </More>
              <More title="Vai trò của từng bot">
                <ul className="list-disc space-y-1 pl-5">
                  {BOT_ROLES.map((r) => (
                    <li key={r}>
                      <B>{BOT_ROLE_LABEL[r]}</B>: {BOT_ROLE_DESC[r]}
                    </li>
                  ))}
                </ul>
                <p>Một việc chỉ chạy khi cả vai trò của bot, quyền dùng bot của bạn và quyền tài khoản web của bạn cùng cho phép.</p>
              </More>
              <More title="Lệnh gõ nhanh (nhắn riêng cho bot)">
                <ul className="list-disc space-y-1 pl-5">
                  {TOGGLEABLE_COMMANDS.map((c) => (
                    <li key={c}>
                      <Cmd>{COMMAND_INFO[c].usage}</Cmd>: {COMMAND_INFO[c].desc}.
                    </li>
                  ))}
                  <li>
                    <Cmd>/ghepnoi</Cmd> kèm mã: ghép nối Zalo với tài khoản web.
                  </li>
                </ul>
              </More>
              <More title="Giới hạn của Zalo">
                <ul className="list-disc space-y-1 pl-5">
                  <li>
                    Mỗi bot gói miễn phí gửi tối đa {ZALO_BASIC_LIMITS.messagesPerMonth.toLocaleString("vi-VN")} tin mỗi tháng (ảnh cũng tính 1 tin), nhắn với tối đa{" "}
                    {ZALO_BASIC_LIMITS.usersPerBot} người và vào tối đa {ZALO_BASIC_LIMITS.groupsPerBot} nhóm.
                  </li>
                  <li>Trong nhóm, bot chỉ thấy tin có tag bot hoặc trả lời tin của bot.</li>
                  <li>Bot chỉ đọc chữ; tin thoại, file, sticker bot không đọc. Tin đã gửi không thu hồi được.</li>
                </ul>
              </More>
              <More title="Sự cố thường gặp">
                <GuideTable
                  head={["Hiện tượng", "Cách xử lý"]}
                  widths={["w-[34%]"]}
                  rows={[
                    ["Gửi báo lỗi 429", "Bot hết hạn mức tin tháng. Kết nối thêm bot khác và mời vào nhóm, hoặc chờ Zalo làm mới."],
                    ["Gửi báo lỗi 401", "Token sai hoặc đã đổi: Hệ thống › Kết nối › Zalo, nút ⋯ › Kiểm tra token, rồi Đổi token nếu cần."],
                    ["Nhóm không hiện trong danh sách", "Chưa đăng ký webhook, hoặc chưa ai tag bot trong nhóm. Có thể thêm nhóm bằng tay bằng mã nhóm."],
                    ["Bot không nhận lệnh của tôi", "Bạn chưa ghép nối với đúng bot đó, quyền dùng bot đang là “Không dùng bot”, hoặc công tắc Trợ lý nhận lệnh đang tắt."],
                    ["Bot nói “chưa có thông tin”", "Kho kiến thức chưa có bài đó. Quản trị viên xem mục Câu hỏi chưa trả lời được và viết thêm."],
                    ["Bài chăm sóc không đăng được", "Xem dòng lỗi đỏ dưới bài: thường do bot hết hạn mức tháng hoặc bot không còn trong nhóm."],
                  ]}
                />
              </More>
            </section>
          </article>
        </div>
      </div>
    </div>
  );
}
