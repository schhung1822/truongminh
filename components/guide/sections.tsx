import Link from "next/link";
import { MAX_STYLES } from "@/lib/design/stylize";
import { BOT_ACCESS_DESC, BOT_ACCESS_LABELS, BOT_ACCESS_LEVELS } from "@/lib/zalo/access";
import { BOT_ROLE_DESC, BOT_ROLE_LABEL, BOT_ROLES } from "@/lib/zalo/bot-roles";
import { COMMAND_INFO, TOGGLEABLE_COMMANDS } from "@/lib/zalo/commands";
import { ZALO_BASIC_LIMITS } from "@/lib/zalo/limits";
import { Figure } from "./figure";
import { B, Bullets, CardGrid, Cmd, FigureRow, Flow, GuideTable, InfoCard, Layers, MenuPath, Note, PhoneRow, RolePill, Section, Split, Steps, SubHead } from "./ui";
import { ChatImages, Tag, ZaloChat } from "./zalo-chat";

/**
 * Nội dung của hai trang hướng dẫn công khai, chia thành từng mục để dùng lại: trang quản trị viên ghép đủ các mục, trang
 * sale chỉ ghép các mục sale cần. Sửa chữ ở đây là cả hai trang cùng đổi. Tên vai trò bot, mức quyền dùng bot, lệnh gõ nhanh
 * và giới hạn của Zalo lấy thẳng từ lib/zalo để không lệch với hệ thống.
 *
 * Ảnh: mỗi <Figure name="..."> là một ô ảnh, file đặt ở public/huong-dan/anh/<name>.png (xem lib/guide/images.ts).
 */

export const GUIDE_UPDATED = "04/12/2026";

export type Audience = "admin" | "sale";

const vn = (n: number) => n.toLocaleString("vi-VN");

/* ---------- Tổng quan ---------- */

export function Overview({ n }: { n: number }) {
  return (
    <Section id="tong-quan" n={n} title="Đọc trong 1 phút" lead="Hệ thống làm gì và làm việc ra sao.">
      <p>
        Hệ thống giúp xưởng <B>dựng ảnh mẫu logo trên chất liệu bằng AI</B>, <B>tính giá sản xuất</B> và <B>gửi cho khách qua Zalo</B>. Có hai cách dùng: bấm trên web, hoặc ra lệnh cho <B>bot Zalo</B> ngay trong nhóm khách.
      </p>
      <Flow
        steps={[
          { title: "Bạn ra lệnh", text: "Tag bot trong nhóm Zalo, nhắn riêng cho bot, hoặc bấm trên web." },
          { title: "Bot nhận việc", text: "Hỏi lại khi thiếu thông tin. Việc ít ảnh thì làm luôn, việc nhiều ảnh chờ bạn nhắn “ok”.", highlight: true },
          { title: "Hệ thống làm", text: "Tra khách, tạo ảnh, tính giá, đúng như bạn tự bấm trên web." },
          { title: "Trả kết quả", text: "Ảnh và câu trả lời về đúng cuộc chat bạn vừa nhắn." },
        ]}
      />
      <Note tone="danger" title="Ba điều phải nhớ.">
        <ol className="mt-1 list-decimal space-y-1 pl-5">
          <li>
            Bot chỉ làm việc cho nhân viên đã ghép nối. <B>Bot không tự trả lời khách.</B>
          </li>
          <li>Việc bot làm được tính cho bạn, kể cả hạn mức tạo ảnh trong ngày.</li>
          <li>
            Ảnh tạo trên web <B>không tự gửi</B> vào nhóm: muốn gửi thì tag bot hoặc tự gửi.
          </li>
        </ol>
      </Note>
    </Section>
  );
}

/* ---------- Phân quyền ---------- */

const SALE_MENU = "Trang chính, Khách hàng, Lịch sử · Hộp thư Zalo, Kịch bản chăm sóc, Hướng dẫn Zalo · Lead · Kiến thức xưởng · Báo giá sản xuất, Hàng chờ đo · Mẫu Pinterest.";

function BotLayers() {
  return (
    <>
      <SubHead>Quyền khi dùng bot Zalo</SubHead>
      <p>
        Một lệnh gửi cho bot chỉ chạy khi <B>cả ba lớp cùng cho phép</B>. Thiếu một lớp, bot sẽ nói rõ là không làm được.
      </p>
      <Layers
        items={[
          { title: "Vai trò của bot", text: "Bot này có nhận loại việc đó không." },
          { title: "Quyền dùng bot của bạn", text: "Bạn được nhờ bot làm tới đâu." },
          { title: "Quyền tài khoản web", text: "Ví dụ sale chỉ thêm logo cho khách mình phụ trách." },
        ]}
        result="Cả ba cùng cho phép thì bot mới làm"
      />
    </>
  );
}

function BotAccessTable() {
  return <GuideTable head={["Mức", "Được làm"]} widths={["w-36"]} rows={BOT_ACCESS_LEVELS.map((a) => [BOT_ACCESS_LABELS[a], BOT_ACCESS_DESC[a]])} />;
}

export function Permissions({ n, audience }: { n: number; audience: Audience }) {
  if (audience === "sale") {
    return (
      <Section id="phan-quyen" n={n} title="Bạn được xem gì, làm gì" lead="Tài khoản Sale thấy các mục làm việc hằng ngày, không thấy các mục cài đặt.">
        <CardGrid>
          <InfoCard title="Xem được">
            <p>{SALE_MENU}</p>
            <p className="mt-2">
              Bạn <B>xem được dữ liệu của mọi người</B> (khách, phiên, ảnh, báo giá).
            </p>
          </InfoCard>
          <InfoCard title="Thao tác được">
            <Bullets>
              <li>Tạo ảnh mẫu, lập báo giá, trả lời hộp thư, đăng bài chăm sóc.</li>
              <li>
                <B>Thêm thương hiệu, logo và tạo ảnh/thiết kế</B> được trong thư mục của mọi khách, kể cả khách do người khác tạo; <B>tạo lại ảnh</B> chỉ với ảnh do mình tạo. Đổi nhãn ảnh thì ai cũng làm được.
              </li>
              <li>Mỗi ngày có một hạn mức lượt tạo ảnh.</li>
            </Bullets>
          </InfoCard>
        </CardGrid>
        <p>Các mục cài đặt (Người dùng, Chất liệu, Thiết lập báo giá, cài đặt chung của Zalo...) chỉ quản trị viên thấy. Cần đổi gì ở đó thì báo quản trị viên. Riêng bot Zalo thì bạn tự thêm và tự quản lý ở mục <B>Bot Zalo</B>.</p>
        <BotLayers />
        <SubHead>Quyền dùng bot của bạn</SubHead>
        <p>
          Quản trị viên đặt cho từng người. Xem mức của mình ở <MenuPath path={["Tài khoản của tôi", "Dùng hệ thống qua Zalo"]} />.
        </p>
        <BotAccessTable />
        <p>Mỗi bot cũng có một vai trò riêng (ví dụ bot chỉ lo chăm sóc nhóm). Nhờ bot một việc ngoài vai trò, bot sẽ nói rõ và bạn chuyển sang bot khác của xưởng.</p>
      </Section>
    );
  }

  return (
    <Section id="phan-quyen" n={n} title="Ai được xem gì, làm gì" lead="Mỗi tài khoản có một vai trò. Vai trò quyết định menu người đó thấy và việc làm được.">
      <SubHead>Ba vai trò trên web</SubHead>
      <GuideTable
        head={["Vai trò", "Xem được", "Thao tác được"]}
        widths={["w-32", undefined, "w-[38%]"]}
        firstBold={false}
        rows={[
          [
            <RolePill key="r" role="sale" />,
            <>
              {SALE_MENU}
              <br />
              <span className="text-neutral-500">Xem được dữ liệu của mọi người.</span>
            </>,
            <>
              Tạo ảnh mẫu, báo giá, trả lời hộp thư, đăng bài chăm sóc. Thêm thương hiệu, logo, tạo ảnh và thiết kế được trong thư mục của mọi khách; chỉ tạo lại được ảnh do mình tạo, còn đổi nhãn ảnh thì ai cũng làm được. Có hạn mức lượt tạo ảnh mỗi ngày.
            </>,
          ],
          [
            <RolePill key="r" role="mkt" />,
            <>
              Như Sale, thêm nhóm <B>Lead Facebook</B> (Thống kê Lead, Hàng chờ trả lời, Bài đăng, Nhóm, Mẫu câu &amp; Fanpage) và mục <B>Kết nối</B> (phần tiện ích Facebook).
            </>,
            "Như Sale, thêm việc quản lý bài đăng, nhóm và mẫu câu của Lead Facebook.",
          ],
          [
            <RolePill key="r" role="admin" />,
            "Toàn bộ menu, thêm: cài đặt chung của Zalo (trong Bot Zalo), Thông tin doanh nghiệp, Thiết lập báo giá, Chất liệu, Trang mẫu, Kiểu thiết kế, Gu cách điệu (kiểu dự phòng khi AI không tự nghĩ được ý tưởng), Prompt, Người dùng, Cấu hình, Kết nối, Thống kê, Nhật ký hoạt động.",
            <>
              <B>Toàn quyền</B>: tạo và khóa tài khoản, kết nối bot, đặt quyền dùng bot, sửa mọi dữ liệu và cấu hình, xem giá vốn.
            </>,
          ],
        ]}
      />
      <BotLayers />
      <SubHead>Quyền dùng bot của từng người</SubHead>
      <p>
        Đặt ở <MenuPath path={["Kết nối", "Zalo", "Nhân viên và quyền"]} />. Đổi là có hiệu lực ngay.
      </p>
      <BotAccessTable />
      <SubHead>Vai trò của từng bot</SubHead>
      <p>
        Đặt ở <MenuPath path={["Hệ thống", "Kết nối", "Zalo"]} />.
      </p>
      <GuideTable head={["Vai trò", "Bot nhận việc gì"]} widths={["w-40"]} rows={BOT_ROLES.map((r) => [BOT_ROLE_LABEL[r], BOT_ROLE_DESC[r]])} />
    </Section>
  );
}

/* ---------- Tạo bot trên Zalo (quản trị viên và sale đều làm được) ---------- */

/**
 * Ba bước tạo bot trong Zalo Bot Creator, dùng ở cả hai trang. Khác nhau ở câu dặn về token: quản trị viên giữ token để tự
 * kết nối, còn sale không có mục Kết nối nên phải gửi riêng token cho quản trị viên.
 */
function CreateBotBody({ audience }: { audience: Audience }) {
  const L = ZALO_BASIC_LIMITS;
  return (
    <>
      <Steps>
        <li>
          Mở Zalo, tìm <B>Zalo Bot Creator</B> và mở Mini App này.
        </li>
        <li>
          Bấm <B>Tạo tài khoản Zalo Bot</B> rồi đặt tên cho bot. Khách sẽ thấy tên này trong nhóm.
        </li>
        <li>
          Tạo xong, bot nhắn cho bạn tin <B>“Khởi tạo Bot thành công”</B> kèm <B>token</B>. Nhấn giữ tin đó để sao chép token. Token giống như mật khẩu của bot:{" "}
          {audience === "sale" ? "chỉ gửi riêng cho quản trị viên, không gửi vào nhóm." : "không gửi cho ai ngoài quản trị viên."}
        </li>
      </Steps>
      <PhoneRow>
        <Figure size="phone" name="timungdungzalobot" caption="1. Tìm “zalo bot creator” trong Zalo." need="Ảnh điện thoại: tìm Zalo Bot Creator trong Zalo" />
        <Figure size="phone" name="taozalobot" caption="2. Danh sách bot và nút Tạo tài khoản Zalo Bot." need="Ảnh điện thoại: màn hình danh sách bot trong Zalo Bot Creator" />
        <Figure size="phone" name="tokenbot" caption="3. Tin báo tạo bot xong, có token (trong ảnh đã che)." need="Ảnh điện thoại: tin Khởi tạo Bot thành công (che token)" />
      </PhoneRow>
      <Note title="Giới hạn của Zalo (gói miễn phí).">
        Mỗi tài khoản Zalo tạo được {L.botsPerAccount} bot. Mỗi bot vào tối đa {L.groupsPerBot} nhóm, nhắn với tối đa {L.usersPerBot} người, gửi tối đa {vn(L.messagesPerMonth)} tin mỗi tháng (ảnh cũng tính 1 tin).
      </Note>
    </>
  );
}

/** Mục riêng của trang sale: tự tạo bot bằng Zalo của mình, rồi nhờ quản trị viên kết nối. */
export function CreateBot({ n }: { n: number }) {
  return (
    <Section id="tao-bot" n={n} title="Tạo bot trên Zalo (làm trên điện thoại)" lead="Bạn tạo bot bằng Zalo của mình, quản trị viên kết nối bot vào hệ thống. Đã có bot của xưởng để dùng thì bỏ qua mục này.">
      <CreateBotBody audience="sale" />
      <SubHead>Tạo xong thì làm gì tiếp</SubHead>
      <Steps>
        <li>
          <B>Gửi riêng token cho quản trị viên.</B> Chỉ quản trị viên kết nối được bot vào hệ thống và chọn vai trò cho bot. Chưa kết nối thì bot chưa nhận lệnh.
        </li>
        <li>
          Khi quản trị viên báo đã kết nối, <B>ghép nối Zalo của bạn với bot đó</B> theo mục{" "}
          <a href="#ghep-noi" className="font-medium text-[#d21628] underline underline-offset-4">
            Ghép nối Zalo
          </a>
          .
        </li>
        <li>
          <B>Mời bot vào nhóm khách:</B> trong Zalo Bot Creator, mở trang thông tin bot, lấy link của bot rồi gửi vào nhóm. Trưởng nhóm bấm vào link và xác nhận thêm bot. Sau đó gõ <Cmd>@tên bot</Cmd> trong nhóm và báo quản trị viên đặt tên nhóm theo tên khách.
        </li>
      </Steps>
      <Note title="Mất token?">
        Trong Zalo Bot Creator, chọn bot, mở <B>Thiết lập chung</B>, làm mới ở mục <B>Bot Token</B>. Zalo gửi token mới qua tin nhắn và token cũ hết hiệu lực ngay, nên phải gửi token mới cho quản trị viên để họ bấm Đổi token.
      </Note>
    </Section>
  );
}

/* ---------- Cài đặt lần đầu (chỉ quản trị viên) ---------- */

export function AdminSetup({ n }: { n: number }) {
  return (
    <Section id="cai-dat" n={n} title="Cài đặt lần đầu" lead="Năm bước, làm một lần. Chỉ tài khoản quản trị viên thấy các mục này.">
      <SubHead badge="Bước 1">Tạo tài khoản cho nhân viên</SubHead>
      <Steps>
        <li>
          Vào <MenuPath path={["Hệ thống", "Người dùng"]} />.
        </li>
        <li>
          Ở khối <B>Thêm tài khoản</B>, nhập <B>Tên</B>, <B>Email đăng nhập</B>, <B>Mật khẩu tạm</B> (từ 8 ký tự), chọn <B>Vai trò</B> rồi bấm <B>Tạo tài khoản</B>.
        </li>
        <li>Gửi email và mật khẩu tạm cho nhân viên. Lần đăng nhập đầu, họ phải tự đặt mật khẩu riêng.</li>
      </Steps>
      <Note title="Lưu ý.">
        Web không có trang tự đăng ký. Nên có ít nhất <B>hai quản trị viên</B> để người này đặt lại mật khẩu được cho người kia. Nhân viên nghỉ việc: bấm <B>Khóa</B>, bot cũng thôi nhận lệnh của họ.
      </Note>
      <Figure name="taonguoidung" caption="Hệ thống › Người dùng: điền khối Thêm tài khoản rồi bấm Tạo tài khoản. Email trong ảnh đã được che." need="Trang Hệ thống > Người dùng, thấy khối Thêm tài khoản" />

      <SubHead badge="Bước 2">Tạo bot trên Zalo (làm trên điện thoại)</SubHead>
      <CreateBotBody audience="admin" />
      <p>Sale và marketing cũng tự tạo bot bằng Zalo của họ theo đúng ba bước này rồi tự kết nối ở mục <B>Bot Zalo</B>, không cần gửi token cho bạn. Bạn vẫn thấy mọi bot của họ và vô hiệu hóa được bot nào không ổn.</p>

      <SubHead badge="Bước 3">Kết nối bot vào hệ thống và bật Zalo</SubHead>
      <Steps>
        <li>
          Vào <MenuPath path={["Zalo", "Bot Zalo"]} /> (cũng là thẻ <B>Zalo</B> trong Hệ thống › Kết nối), bấm <B>Thêm bot</B>.
        </li>
        <li>
          Nhập <B>Tên bot trên Zalo</B> (gõ đúng tên bot đang hiện trong Zalo, bot dựa vào tên này để biết mình được tag), dán <B>Token của bot</B>, chọn bot này là <B>bot chung của xưởng</B> hay bot riêng của bạn, rồi bấm <B>Kiểm tra và thêm</B>. Token đúng thì hệ thống mới lưu, tự đăng ký webhook (đường để bot nhận tin) và mở trang riêng của bot.
        </li>
        <li>
          Trang của bot có khung <B>Các bước để bot chạy</B>: bước nào chưa xong thì làm ngay tại đó (đăng ký webhook, nhập tên trên Zalo, ghép nối, thêm vào nhóm).
        </li>
        <li>
          Ở phần <B>Tên và vai trò</B>, chọn <B>Vai trò</B> cho bot (bảng ở mục phân quyền phía trên) rồi bấm Lưu.
        </li>
        <li>
          Vào <MenuPath path={["Kết nối", "Zalo", "Cài đặt chung"]} />, gạt công tắc <B>Bật Zalo</B>. Ở mục <B>Bật / tắt chức năng</B>, bật thêm <B>Trợ lý nhận lệnh</B> và <B>Ghép nối nhân viên</B>.
        </li>
      </Steps>
      <Figure name="themzalobot" caption="Hệ thống › Kết nối › thẻ Zalo: nút Thêm bot; mỗi bot một thẻ có số tin đã gửi và tình trạng." need="Trang Hệ thống > Kết nối > Zalo, có ít nhất một bot đã kết nối" />
      <Split>
        <div className="space-y-4">
          <Figure size="dialog" name="dienthongtinzalobot" caption="Hộp Thêm bot Zalo: tên bot trên Zalo, token, nút Kiểm tra và thêm." need="Hộp thoại Thêm bot Zalo" />
          <Note tone="info" title="Kiểm tra trên điện thoại (không bắt buộc).">
            Trong Zalo Bot Creator, chọn bot, mở <B>Thiết lập chung</B>: ô Webhook URL đã trỏ về hệ thống là được, không cần nhập tay. Mất token thì làm mới ở mục <B>Bot Token</B>: Zalo gửi token mới qua tin nhắn và token cũ hết hiệu lực ngay, sau đó vào web bấm <B>Đổi token</B> ở bot đó.
          </Note>
        </div>
        <Figure size="phone" name="thietlapchung_zalobot" caption="Zalo Bot Creator › Thiết lập chung: Webhook URL, Secret Token và Bot Token." need="Ảnh điện thoại: Zalo Bot Creator > bot > Thiết lập chung" />
      </Split>

      <SubHead badge="Bước 4">Mời bot vào nhóm khách</SubHead>
      <Steps>
        <li>
          Trong Zalo Bot Creator, mở trang thông tin bot và lấy <B>link của bot</B>.
        </li>
        <li>
          Gửi link đó vào nhóm Zalo. <B>Trưởng nhóm</B> bấm vào link và xác nhận thêm bot.
        </li>
        <li>
          Trong nhóm, gõ <Cmd>@tên bot</Cmd> hoặc trả lời một tin của bot. Nhóm sẽ hiện ở phần <B>Nhóm của bot</B> trên trang của bot đó (quản trị viên xem mọi nhóm ở <MenuPath path={["Kết nối", "Zalo", "Nhóm"]} />).
        </li>
        <li>
          Bấm <B>Gửi tin thử</B>, rồi <B>đặt tên nhóm theo tên khách</B>: bot lấy tên này làm tên khách hàng khi nhận logo mới.
        </li>
      </Steps>
      <FigureRow>
        <Figure name="z2-moi-bot-vao-nhom" caption="Gửi link bot vào nhóm, trưởng nhóm xác nhận thêm bot." need="Ảnh Zalo: link bot gửi trong nhóm và màn hình xác nhận thêm bot" />
        <Figure name="04-nhom-gui-anh" caption="Kết nối › Zalo › Nhóm: bảng nhóm, nút Gửi tin thử và ô tên nhóm." need="Trang Kết nối > Zalo > Nhóm, thấy bảng Nhóm Zalo" />
      </FigureRow>

      <SubHead badge="Bước 5">Cấp quyền dùng bot cho từng nhân viên</SubHead>
      <Steps>
        <li>
          Vào <MenuPath path={["Kết nối", "Zalo", "Nhân viên và quyền"]} />.
        </li>
        <li>
          Ở cột <B>Quyền dùng bot</B>, chọn mức cho từng người.
        </li>
        <li>
          Bấm <B>Chép hướng dẫn</B> rồi dán gửi cho người đó. Họ tự ghép nối theo mục{" "}
          <a href="#ghep-noi" className="font-medium text-[#d21628] underline underline-offset-4">
            Ghép nối Zalo
          </a>
          , không cần bạn duyệt.
        </li>
      </Steps>
      <Figure name="laymaghepnoi" caption="Kết nối › Zalo › Nhân viên và quyền: chọn Quyền dùng bot, bấm Chép hướng dẫn để gửi cho nhân viên. Mã ghép nối và email trong ảnh đã được che." need="Trang Kết nối > Zalo > Nhân viên và quyền (che mã ghép nối)" />
    </Section>
  );
}

/* ---------- Việc của sale ---------- */

export function FirstLogin({ n }: { n: number }) {
  return (
    <Section id="dang-nhap" n={n} title="Đăng nhập lần đầu" lead="Tài khoản do quản trị viên tạo, không tự đăng ký được.">
      <Split>
        <div className="space-y-4">
          <Steps>
            <li>
              Mở{" "}
              <Link href="/login" className="font-medium text-[#d21628] underline underline-offset-4">
                trang đăng nhập
              </Link>
              , nhập <B>Email</B> và <B>mật khẩu tạm</B> do quản trị viên gửi, bấm <B>Đăng nhập</B>.
            </li>
            <li>Hệ thống yêu cầu đặt mật khẩu mới ngay. Đặt xong là vào được.</li>
            <li>Quên mật khẩu: báo quản trị viên đặt lại mật khẩu tạm.</li>
          </Steps>
          <Note title="Đổi mật khẩu về sau.">
            Bấm tên mình ở góc phải, chọn <B>Tài khoản và mật khẩu</B>. Ở đó cũng xem được các thiết bị đang đăng nhập.
          </Note>
        </div>
        <Figure
          name="01-dang-nhap"
          caption="Trang đăng nhập: (1) email, (2) mật khẩu, (3) nút Đăng nhập."
          need="Trang đăng nhập"
          marks={[
            { n: 1, x: 15, y: 38.7 },
            { n: 2, x: 15, y: 55.2 },
            { n: 3, x: 15, y: 75.2 },
          ]}
        />
      </Split>
    </Section>
  );
}

export function Pairing({ n }: { n: number }) {
  return (
    <Section id="ghep-noi" n={n} title="Ghép nối Zalo với tài khoản của bạn" lead="Làm một lần cho mỗi bot. Chưa ghép nối thì bot không nhận lệnh của bạn.">
      <Split>
        <div className="space-y-4">
          <Steps>
            <li>
              Trên web, bấm tên mình ở góc phải, chọn <B>Tài khoản và mật khẩu</B>. Ở trang Tài khoản của tôi, xem mục <B>Dùng hệ thống qua Zalo</B>.
            </li>
            <li>
              Bấm <B>Chép</B> để lấy dòng lệnh có mã 6 số của riêng bạn, ví dụ <Cmd>/ghepnoi 482913</Cmd>.
            </li>
            <li>
              Mở Zalo, vào chat <B>riêng</B> với bot của xưởng, dán và gửi.
            </li>
            <li>Bot báo đã ghép nối là dùng được ngay. Xưởng có nhiều bot thì gửi dòng đó cho từng bot bạn làm việc cùng.</li>
          </Steps>
          <Note tone="danger" title="Giữ kín mã.">
            Ai có mã là ra lệnh được cho bot dưới tên bạn. Không gửi mã vào nhóm. Nghi lộ thì bấm <B>Đổi mã</B>. Nhập sai 5 lần, bot im với bạn 1 giờ.
          </Note>
        </div>
        <Figure
          size="phone"
          name="ghepnoi_zalo"
          caption="Chat riêng với bot: gửi lệnh ghép nối, bot báo đã ghép nối (mã trong ảnh đã che)."
          need="ảnh Zalo: chat riêng với bot, tin /ghepnoi và câu bot trả lời (che mã thật)"
          fallback={
            <ZaloChat
              title="Bot Trường Minh"
              sub="Chat riêng với bot"
              caption="Minh họa: gửi lệnh ghép nối trong chat riêng với bot."
              messages={[
                { from: "me", who: "Bạn", body: "/ghepnoi 482913" },
                { from: "bot", who: "Bot Trường Minh", body: "Đã ghép nối Zalo này với tài khoản Nguyễn Thu Lan (Sale)." },
              ]}
            />
          }
        />
      </Split>
      <Figure name="maghepnoicanhan" caption="Bấm tên mình ở góc phải › Tài khoản và mật khẩu. Mục Dùng hệ thống qua Zalo có dòng lệnh ghép nối, nút Chép và Đổi mã. Mã và email trong ảnh đã được che." need="Trang Tài khoản của tôi, mục Dùng hệ thống qua Zalo (che mã thật)" />
    </Section>
  );
}

export function BotInGroup({ n }: { n: number }) {
  return (
    <Section id="bot-trong-nhom" n={n} title="Ra lệnh cho bot trong nhóm khách" lead="Tag bot rồi nói việc cần làm bằng lời thường, không cần nhớ cú pháp.">
      <p>Bot hỏi lại khi thiếu thông tin và gửi kết quả vào đúng nhóm đó. Khách trong nhóm tag bot thì bot không làm.</p>
      <GuideTable
        head={["Bạn muốn", "Nhắn trong nhóm"]}
        widths={["w-[38%]"]}
        firstBold={false}
        rows={[
          [
            <>
              <B>Chưa biết gõ sao</B>
            </>,
            <>
              <Cmd>@Bot mẫu lệnh</Cmd> <span className="text-neutral-500">(bot gửi sẵn một tin: nhấn giữ để chép, thay chỗ trong [ ] rồi gửi; cũng có &quot;mẫu lệnh gắn sản phẩm&quot;, &quot;mẫu lệnh cách điệu&quot;, &quot;mẫu lệnh giá&quot;)</span>
            </>,
          ],
          [
            <>
              Làm catalog cho <B>logo mới</B>
            </>,
            <>
              Gửi ảnh logo vào nhóm kèm <Cmd>@Bot toàn bộ chất liệu, anh Hùng, adidas</Cmd> <span className="text-neutral-500">(lần lượt: kiểu, tên khách, thương hiệu; thay &quot;toàn bộ chất liệu&quot; bằng &quot;catalog&quot; để AI chỉ chọn vài chất liệu hợp logo)</span>
            </>,
          ],
          [
            <>
              Xem logo <B>đúng cỡ thật</B> trên tấm decal
            </>,
            <>
              Nói thêm chiều rộng của logo: <Cmd>@Bot làm các chất liệu decal cho logo này rộng 3cm</Cmd> <span className="text-neutral-500">(bot tự tính chiều cao, vẽ logo đúng cỡ đó trên từng chất liệu để thấy đúng phần caro, dải màu, họa tiết sẽ cắt; tính lượt như catalog thường. Không nói cỡ thì làm như bình thường)</span>
            </>,
          ],
          [
            "Làm logo theo ảnh mẫu",
            <>
              <Cmd>@Bot theo mẫu</Cmd>, rồi gửi lần lượt ảnh mẫu, ảnh logo, tên khách và thương hiệu <span className="text-neutral-500">(mỗi thứ một tin, tin nào cũng tag bot; logo đã có trong hệ thống thì chỉ cần ảnh mẫu rồi tên thương hiệu; gửi 2 ảnh cùng lúc thì bot hỏi lại ảnh nào là logo. Logo được xếp theo bố cục và kiểu chữ của mẫu; cần y nguyên logo thì thêm &quot;giữ nguyên logo&quot;)</span>
            </>,
          ],
          [
            <>
              Đặt <B>logo gốc</B> của một thương hiệu
            </>,
            <>
              Gửi ảnh logo (hoặc trả lời vào ảnh đó) rồi nhắn <Cmd>@Bot đây là logo gốc của Cà phê Gió</Cmd> <span className="text-neutral-500">(hoặc làm trên web: thư mục khách → Logo gốc. Từ đó lệnh chỉ nêu tên thương hiệu thì bot dùng luôn logo gốc, không hỏi chọn bản nào; không tốn lượt)</span>
            </>,
          ],
          ["Làm catalog cho khách đã có", <Cmd key="c">@Bot làm catalog cho Cà phê Gió</Cmd>],
          [
            <>
              <B>Lưu logo</B> khách gửi để dùng sau, chưa làm catalog
            </>,
            <>
              Gửi ảnh logo vào nhóm kèm <Cmd>@Bot lưu lại các logo này</Cmd> <span className="text-neutral-500">(trong nhóm khách của Zalo cá nhân, trợ lý nhìn ảnh nên gửi nhiều ảnh, hoặc một ảnh có nhiều logo, đều được tách riêng: mỗi logo lưu thành một thương hiệu trong thư mục khách, tối đa 8 logo một lần; logo nằm trong ảnh chụp được vẽ lại sạch, tốn một lượt mỗi logo, còn tệp logo sạch thì lưu nguyên, không tốn lượt. Nhắn riêng cho bot thì bot lưu nguyên ảnh vừa gửi thành một logo: nói kèm tên khách và thương hiệu. Sau đó: &quot;làm catalog cho các logo vừa lưu&quot;)</span>
            </>,
          ],
          [
            <>
              <B>Hỏi mẫu trong ảnh đã làm chưa</B>, không tốn lượt tạo ảnh
            </>,
            <>
              Gửi ảnh mẫu kèm <Cmd>@Bot mẫu này có catalog chưa?</Cmd> <span className="text-neutral-500">(bot so ảnh với tối đa 36 logo mới nhất trong thư mục khách rồi báo logo nào trùng, đã có catalog hay chưa, làm ngày nào; có rồi thì nhắn &quot;gửi lại catalog&quot; kèm tên logo để nhận lại ảnh cũ. Nhắn riêng cho bot thì nói kèm tên khách)</span>
            </>,
          ],
          [
            "Cách điệu logo theo chất liệu khách chọn",
            <>
              <Cmd>@Bot số 3 và 14</Cmd> <span className="text-neutral-500">(số in trên ảnh catalog, đánh liên tục qua mọi ảnh; mỗi mẫu ra một ảnh gồm 4 kiểu khắc / cắt khác nhau của chính logo đó, bot nhắc lại mã và tên mẫu; nói thêm &quot;làm 12 mẫu&quot; để có nhiều hơn, tối đa {MAX_STYLES}; mặc định thiết kế cho ngành thời trang may mặc, ngành khác thì nói thêm). AI tự xem logo rồi nghĩ ý tưởng, logo gốc giữ nguyên, mỗi mẫu thêm một ý đơn giản, cắt khắc và ép lên áo được: vài nét to bên trong, viền theo dáng, một điểm nhấn, một hình nhỏ bên ngoài; phần lớn không có khuôn. Muốn logo nằm trên tấm, nhãn, khung thì nói thêm &quot;đặt trên tấm nền&quot;.</span>
            </>,
          ],
          [
            "Cách điệu mà giữ nguyên dáng logo, hoặc theo ảnh mẫu",
            <>
              <Cmd>@Bot số 5 cách điệu 8 mẫu, giữ nguyên logo, chỉ đổi cắt xẻ bên trong</Cmd> <span className="text-neutral-500">(đường viền ngoài và chữ giữ nguyên, không thêm tấm nền). Có ảnh mẫu thì gửi kèm hoặc reply vào ảnh đó, nói thêm &quot;theo phong cách ảnh mẫu này&quot;, tối đa 3 ảnh. Gửi ảnh mẫu sau khi bot đã làm thì nhắn &quot;ý tôi là thế này&quot;, bot làm lại theo mẫu. Bot không chắc nên đổi phần nào thì hỏi lại một câu.</span>
            </>,
          ],
          [
            "Thêm ý tưởng từ mẫu cách điệu đã ưng",
            <>
              <Cmd>@Bot thêm 10 ý tưởng từ mẫu 1 và 8</Cmd> <span className="text-neutral-500">(AI xem đúng các mẫu đó rồi nghĩ tiếp; muốn nói về mẫu của album cũ thì reply vào ảnh album đó)</span>
            </>,
          ],
          [
            "Làm tiếp lượt cách điệu vừa gửi",
            <>
              <Cmd>@Bot 3 và 7, tiếp tục đi</Cmd> <span className="text-neutral-500">hoặc chỉ</span> <Cmd>@Bot tiếp tục đi</Cmd>{" "}
              <span className="text-neutral-500">
                (reply vào ảnh nào thì bot làm tiếp từ các mẫu trên ảnh đó; gửi lại ảnh có khoanh số thì bot đọc số; gửi ảnh của nơi khác thì bot theo phong cách ảnh đó; không chỉ mẫu nào thì bot lấy các mẫu đã thích, chưa thích mẫu nào thì nghĩ thêm ý mới). Không nói số lượng thì bot làm bằng lượt trước: lượt trước 20 mẫu là thêm 20 mẫu, tốn 5 lượt tạo ảnh mỗi chất liệu.
              </span>
            </>,
          ],
          [
            "Sửa mẫu cách điệu đã gửi",
            <>
              <Cmd>@Bot mẫu 8 cho ruột đặc lại</Cmd> <span className="text-neutral-500">hoặc</span> <Cmd>@Bot mẫu 8 làm sang chất liệu số 12</Cmd>{" "}
              <span className="text-neutral-500">
                (mỗi mẫu ra một mẫu đã sửa, phần không nhắc tới giữ nguyên; reply vào ảnh thì không cần nói số). Muốn loại vài mẫu rồi làm thêm thì nhắn &quot;bỏ mẫu 2 và 5, ra thêm đi&quot;.
              </span>
            </>,
          ],
          [
            "Xem logo trên một sản phẩm",
            <>
              <Cmd>@Bot số 3 và 14 làm móc khóa</Cmd> <span className="text-neutral-500">(nêu tên sản phẩm thì bot đặt logo lên sản phẩm đó)</span>
            </>,
          ],
          [
            "Lưu mẫu khách ưng vào thư mục Yêu thích",
            <>
              <Cmd>@Bot thích mẫu 3 và 5</Cmd> <span className="text-neutral-500">(số in trên lượt ảnh bot vừa gửi: ảnh cách điệu thì lưu mẫu cách điệu, ảnh thiết kế thì lưu cả ảnh; sau ảnh catalog phải nói rõ &quot;lưu mẫu 3 vào yêu thích&quot;, vì nhắn số trơn là chọn chất liệu để thiết kế. Bỏ: &quot;bỏ mẫu 3 khỏi yêu thích&quot;)</span>
            </>,
          ],
          ["Tạo ảnh theo mẫu khách từng ưng", <Cmd key="c">@Bot tạo ảnh cho khách Cà phê Gió theo mẫu khách từng ưng</Cmd>],
          ["Tính giá", <Cmd key="c">@Bot tính giá số 3, logo rộng 5 cm, 1000 cái</Cmd>],
          ["Lưu báo giá vừa tính", <Cmd key="c">lưu báo giá</Cmd>],
          ["Gửi lại mẫu cũ (không tốn lượt)", <Cmd key="c">@Bot gửi lại mẫu thiết kế lần trước của Cà phê Gió</Cmd>],
          ["Xem thông tin một chất liệu (kèm ảnh mẫu)", <Cmd key="c">@Bot chất liệu ZY-11198-1 dày bao nhiêu, màu gì?</Cmd>],
          ["Hỏi kỹ thuật", <Cmd key="c">@Bot mẫu dày 0.3 mm khắc được không?</Cmd>],
          [
            "Hỏi tiến độ, hạn mức",
            <>
              <Cmd>@Bot xong chưa?</Cmd> <Cmd>@Bot còn bao nhiêu lượt?</Cmd>
            </>,
          ],
          [
            "Đồng ý hoặc hủy đề xuất của bot",
            <>
              <Cmd>ok</Cmd> <Cmd>thôi</Cmd> <span className="text-neutral-500">(đề xuất quá 30 phút tự hết hiệu lực)</span>
            </>,
          ],
        ]}
      />
      <Split>
        <Figure
          name="z4-tag-bot-nhom"
          caption="Tag bot giao việc trong nhóm khách."
          need="ảnh Zalo: một lần tag bot trong nhóm, bot nhận việc, bot gửi ảnh"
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
                { from: "bot", who: "Bot Trường Minh", body: "Dạ em nhận rồi ạ. Em đang làm 2 ảnh thiết kế cho Cà phê Gió bằng chất liệu khách đã chốt lần trước, xong em gửi lại ngay đây." },
                {
                  from: "bot",
                  who: "Bot Trường Minh",
                  body: (
                    <>
                      Em gửi 2 ảnh thiết kế ạ.
                      <ChatImages labels={["ảnh 1", "ảnh 2"]} />
                    </>
                  ),
                },
              ]}
            />
          }
        />
        <div className="space-y-3">
          <Note title="Đọc lại câu bot trả lời.">Xem bot nói đúng tên khách, thương hiệu, chất liệu và ảnh nó đã lấy chưa; với việc nhiều ảnh, xem kỹ rồi mới nhắn “ok”. AI đôi khi hiểu chưa đúng.</Note>
          <Note title="Bot chỉ thấy tin có tag.">
            Zalo chỉ gửi cho bot những tin có @bot hoặc tin trả lời bot. Logo phải gửi <B>kèm tag</B>.
          </Note>
          <Note title="Trong nhóm bot nói ít.">Khi báo giá, bot chỉ gửi số lượng, đơn giá, thành tiền. Chi tiết nội bộ thì nhắn riêng cho bot.</Note>
        </div>
      </Split>
    </Section>
  );
}

export function BotPrivate({ n }: { n: number }) {
  return (
    <Section id="nhan-rieng" n={n} title="Nhắn riêng cho bot" lead="Dùng cho những việc khách không nên thấy. Nhắn riêng thì không cần tag.">
      <p>
        Ví dụ: bản nháp bài chăm sóc nhóm, giá chi tiết, tra khách theo tên gần đúng. Mỗi bài chăm sóc có một mã (<Cmd>B1</Cmd>, <Cmd>B2</Cmd>...) để bạn gọi khi sửa hoặc đăng.
      </p>
      <Split>
        <GuideTable
          head={["Bạn muốn", "Nhắn riêng cho bot"]}
          widths={["w-[34%]"]}
          firstBold={false}
          rows={[
            ["Lên kịch bản chăm sóc", <Cmd key="c">lên kịch bản nhóm Cà phê Gió 2 ngày, chủ đề Giáng sinh</Cmd>],
            ["Sửa một bài", <Cmd key="c">sửa B2 ngắn gọn hơn</Cmd>],
            [
              "Dời lịch, bỏ bài",
              <>
                <Cmd>đổi B3 sang 8 giờ tối</Cmd> <Cmd>bỏ B4</Cmd>
              </>,
            ],
            [
              "Đăng bài",
              <>
                <Cmd>đăng B1 ngay</Cmd>, bot nhắc lại nội dung, nhắn <Cmd>ok</Cmd> thì bot mới đăng
              </>,
            ],
            ["Xem giá chi tiết", "Hỏi giá như ở nhóm, bot trả thêm khổ cuộn, tiền vật liệu, phí từng công đoạn"],
            [
              "Lệnh gõ nhanh",
              <ul key="c" className="space-y-1">
                {TOGGLEABLE_COMMANDS.map((c) => (
                  <li key={c}>
                    <Cmd>{COMMAND_INFO[c].usage}</Cmd> {COMMAND_INFO[c].desc}
                  </li>
                ))}
              </ul>,
            ],
          ]}
        />
        <Figure
          name="z5-nhan-rieng-kich-ban"
          caption="Lên và đăng bài chăm sóc qua chat riêng với bot."
          need="ảnh Zalo: chat riêng với bot, lên kịch bản và đăng một bài"
          fallback={
            <ZaloChat
              title="Bot Trường Minh"
              sub="Chat riêng với bot"
              caption="Minh họa: lên và đăng bài chăm sóc qua chat riêng."
              messages={[
                { from: "me", who: "Bạn", body: "lên kịch bản nhóm Cà phê Gió 2 ngày, chủ đề Giáng sinh" },
                {
                  from: "bot",
                  who: "Bot Trường Minh",
                  body: (
                    <>
                      B1 · 9:00 hôm nay · Chào buổi sáng cả nhà…
                      <br />
                      B2 · 20:00 hôm nay · Mẫu tem mới…
                      <br />
                      B3 · 9:00 ngày mai · …
                    </>
                  ),
                },
                { from: "me", who: "Bạn", body: "đăng B1 ngay" },
                { from: "bot", who: "Bot Trường Minh", body: "(nhắc lại nội dung B1 và tên nhóm) Anh/chị nhắn “ok” để em đăng, hoặc “thôi” để bỏ." },
              ]}
            />
          }
        />
      </Split>
    </Section>
  );
}

export function WebTasks({ n }: { n: number }) {
  return (
    <Section id="tren-web" n={n} title="Thao tác trên web" lead="Những việc sale làm nhiều nhất khi mở hệ thống trên trình duyệt.">
      <SubHead>Tạo ảnh mẫu cho một logo</SubHead>
      <Steps>
        <li>
          Vào <B>Khách hàng</B> (hoặc <B>Trang chính</B>), mở thư mục khách hàng rồi thư mục thương hiệu, <B>bấm vào logo</B> cần làm. Khách mới thì bấm <B>Khách hàng mới</B>, <B>Thương hiệu mới</B> rồi <B>Tải logo mới</B>; bạn chỉ tải được logo cho khách mình phụ trách.
        </li>
        <li>
          Một thương hiệu có nhiều bản logo thì chỉ định một bản làm <B>logo gốc</B>: bấm vào logo đó rồi bấm <B>Đặt làm logo gốc</B>, hoặc tải thẳng vào thư mục <B>Logo gốc</B> trong thư mục của khách (<MenuPath path={["Khách hàng", "tên khách", "Logo gốc"]} />). Từ đó lệnh gửi bot Zalo chỉ nêu tên thương hiệu thì dùng luôn bản này.
        </li>
        <li>
          Logo <B>dạng nhãn</B> (chữ và biểu tượng nằm trên một tấm nền riêng: nhãn chữ nhật, huy hiệu tròn, khiên...) được hệ thống tự nhận ở lần tạo ảnh đầu tiên, và ảnh mẫu giữ nguyên hình tấm đó. Nếu ảnh ra sai kiểu (logo dạng nhãn mà bị cắt ôm theo chữ, hoặc logo thường mà bị thêm tấm nền), tick hoặc bỏ tick ô <B>Logo đang chọn là dạng nhãn / huy hiệu</B> ngay dưới các logo rồi bấm <B>Tạo lại</B> ở ảnh sai.
        </li>
        <li>
          <B>Chọn cách tạo ảnh</B> bằng một trong bốn nút bên dưới logo:
          <div className="my-2">
          <Bullets>
            <li>
              <B>AI chọn chất liệu</B>: AI xem logo và chọn các chất liệu hợp nhất. Ít ảnh, ít tốn lượt nhất.
            </li>
            <li>
              <B>Tất cả chất liệu</B>: tạo với mọi chất liệu đang bật. Tốn nhiều lượt, hệ thống hỏi lại trước khi làm.
            </li>
            <li>
              <B>Chọn bộ chất liệu</B>: tự chọn trong các trang mẫu lập sẵn, xác nhận rồi bấm <B>Bắt đầu tạo ảnh</B>.
            </li>
            <li>
              <B>Mẫu Pinterest</B>: thiết kế theo một mẫu khách thích.
            </li>
          </Bullets>
          </div>
          Dòng <B>Chi phí ước tính</B> cho biết mỗi cách tốn bao nhiêu. Tick <B>Chất lượng cao</B> khi cần logo to, nét hơn (tốn gấp đôi lượt).
        </li>
        <li>
          Decal có <B>caro, dải màu, đường chéo hay nhiều họa tiết</B>: nhập chiều rộng thật vào ô <B>Logo rộng ... cm</B>. Hệ thống tính chiều còn lại, lấy đúng phần sẽ cắt trên ảnh từng tấm decal rồi để AI vẽ theo đúng cỡ đó; tính lượt như ảnh thường. Logo là ảnh chụp, hoặc lớn hơn tấm decal mẫu 5 x 11 cm, thì ảnh vẫn làm theo cách thường.
        </li>
        <li>Hệ thống chuyển sang trang phiên và bắt đầu tạo ảnh. Để trang mở, trang tự cập nhật khi xong.</li>
        <li>
          Ở trang kết quả, các mẫu được <B>đánh số liên tục qua mọi ảnh</B> (ảnh 1 là 1 đến 8, ảnh 2 là 9 đến 16...); mã và tên từng mẫu xem ở <B>Danh sách mẫu</B> bên phải. <B>Bấm số dưới ảnh</B> hoặc bấm một dòng trong danh sách để chọn mẫu khách ưng, rồi sang <B>Bước 2</B>. Mặc định hệ thống <B>cách điệu</B>: AI xem logo và chất liệu, giữ nguyên logo gốc và nghĩ 4 ý tưởng, mỗi ý thêm một chi tiết khác nhau, rồi vẽ chung vào một ảnh có đánh số từng mẫu. Chỉ muốn đổi bên trong, không thêm gì ở ngoài thì ở ô <B>Cách làm</B> chọn <B>chỉ đổi cắt xẻ bên trong</B>; muốn logo nằm trên tấm, nhãn, khung thì chọn <B>đặt logo trên tấm nền</B>. Muốn xem logo trên một món đồ thì chọn <B>Đặt lên sản phẩm</B>.
        </li>
        <li>
          Gửi khách: bấm biểu tượng <B>Copy</B> dưới ảnh rồi dán (Ctrl+V) vào Zalo, hoặc lấy cả bộ bằng nút <B>ZIP</B>, <B>PDF</B>, <B>Copy</B> ở góc trên bên phải.
        </li>
        <li>
          Khách ưng mẫu nào thì bấm <B>trái tim</B>: dưới ảnh cách điệu có tim kèm số từng mẫu, dưới ảnh thiết kế có tim cho cả ảnh, trong <B>Danh sách mẫu</B> có tim cho từng chất liệu. Các món đã thả tim nằm ở thư mục <B>Yêu thích</B> trong thư mục của khách (<MenuPath path={["Khách hàng", "tên khách", "Yêu thích"]} />), để lần sau xem lại gu của khách; bot Zalo và AI cũng đọc thư mục này khi tư vấn chất liệu và nghĩ kiểu cách điệu.
        </li>
      </Steps>
      <Figure name="taoanhchatlieu" caption="Khách hàng: chọn logo, rồi chọn một trong bốn cách tạo ảnh. Các phiên đã làm với logo đó nằm bên dưới." need="Trang Khách hàng: đã chọn logo, thấy bốn nút chọn cách tạo ảnh" />
      <Figure name="thanhpham" caption="Trang kết quả: bấm số dưới ảnh để chọn chất liệu khách ưng rồi bấm Bước 2: Thiết kế. Góc trên bên phải có nút ZIP và PDF; dưới mỗi ảnh có nút tải về và copy riêng ảnh đó." need="Trang kết quả một phiên: ảnh catalog có số, nút tải và copy từng ảnh" />

      <SubHead>Báo giá sản xuất</SubHead>
      <Steps>
        <li>
          Vào <MenuPath path={["Báo giá", "Báo giá sản xuất"]} />. Điền lần lượt năm ô bên trái: <B>Logo</B>, <B>Chất liệu</B>, <B>Kích thước logo</B> (nhập chiều rộng, chiều cao hệ thống tự tính), <B>Số lượng</B> (để trống thì tính theo các mốc chuẩn của xưởng) và <B>Mức phức tạp của logo</B>.
        </li>
        <li>
          Bấm <B>Tính giá</B>. Bảng giá theo số lượng hiện bên phải. Bấm <B>Sao chép bảng giá gửi khách</B> để dán vào Zalo; muốn giữ lại thì bấm <B>Lưu báo giá</B>.
        </li>
        <li>
          Giá ghi <B>Tạm tính</B> là giá theo mức phức tạp bạn chọn. Mẫu cần đo thời gian máy sẽ vào <B>Hàng chờ đo</B> để thợ đo; đo xong giá tự tính lại.
        </li>
      </Steps>
      <Figure name="tinhgiasanxuat" caption="Báo giá sản xuất: điền năm ô bên trái rồi bấm Tính giá, bảng giá hiện bên phải. Các số nội bộ (giá vật liệu, phí cắt) trong ảnh đã được che." need="Trang Báo giá sản xuất, đã có bảng giá theo mốc số lượng" />

      <SubHead>Các mục khác trong menu</SubHead>
      <GuideTable
        head={["Mục", "Dùng để"]}
        widths={["w-44"]}
        rows={[
          ["Lịch sử", "Mở lại mọi phiên đã tạo, xếp theo Khách hàng › Thương hiệu › Logo. Lọc “Của tôi” để xem phiên của mình."],
          ["Hộp thư Zalo", "Xem tin khách nhắn bot và trả lời ngay trên web; gửi ảnh mẫu của một phiên cho khách. Bot không tự trả lời ở đây."],
          [
            "Kịch bản chăm sóc",
            <>
              Xem các bài AI đã lên cho từng nhóm, sửa chữ, đổi ảnh rồi bấm <B>Đăng ngay</B>.
            </>,
          ],
          [
            "Mẫu Pinterest",
            <>
              Xem mẫu tham khảo, copy gửi khách, hoặc bấm <B>Thiết kế theo mẫu</B> để AI làm logo của khách theo mẫu đó.
            </>,
          ],
          [
            "Kiến thức xưởng",
            <>
              Tra thông tin để tư vấn. Mục <B>Công khai</B> nói thẳng với khách được; mục <B>Nội bộ</B> chỉ để bạn hiểu, không gửi nguyên văn cho khách.
            </>,
          ],
          ["Lead", "Danh sách khách để lại số điện thoại trên Facebook; lọc “Gán cho tôi” để xem lead của mình."],
          ["Hướng dẫn Zalo", "Bản hướng dẫn chi tiết hơn ngay trong hệ thống (cần đăng nhập), có thêm nhiều câu lệnh mẫu."],
        ]}
      />
    </Section>
  );
}

/* ---------- Lưu ý và sự cố ---------- */

export function Notes({ n }: { n: number }) {
  return (
    <Section id="luu-y" n={n} title="Lưu ý khi sử dụng" lead="Những điều hay nhầm nhất. Đọc một lần trước khi dùng với khách thật.">
      <CardGrid>
        <InfoCard title="Khi làm việc trong nhóm có khách">
          <Bullets>
            <li>
              <B>Tin đã gửi không thu hồi được.</B> Đọc lại trước khi nhắn “ok”.
            </li>
            <li>
              Việc nội bộ (bản nháp bài chăm sóc, giá chi tiết) thì <B>nhắn riêng</B> cho bot.
            </li>
            <li>
              Trong nhóm, gõ <B>đúng tên khách hoặc thương hiệu</B>. Bot không tra tên gần đúng ở nhóm và không nhắc tới khách khác.
            </li>
            <li>Bot không tự trả lời khách. Khách hỏi gì, bạn là người trả lời.</li>
          </Bullets>
        </InfoCard>
        <InfoCard title="Khi ra lệnh cho bot">
          <Bullets>
            <li>
              Bot trả lời sau <B>5 đến 20 giây</B>. Đừng gửi lặp lại cùng một lệnh.
            </li>
            <li>
              Bot <B>chỉ đọc chữ</B>. Tin thoại, file, sticker bot không đọc.
            </li>
            <li>
              Bot nhớ mạch chuyện khoảng 2 giờ. Thấy bot lẫn sang chuyện cũ thì nhắn riêng <Cmd>/reset</Cmd>.
            </li>
            <li>Bot nhớ ảnh logo gửi trong 24 giờ gần nhất.</li>
            <li>
              Bot chưa có thông tin thì nói thẳng là chưa có. <B>Đừng tự đoán</B> giá hay thời gian thay bot.
            </li>
          </Bullets>
        </InfoCard>
        <InfoCard title="Hạn mức và chi phí">
          <Bullets>
            <li>
              <B>Mỗi ảnh tạo tốn một lượt</B>, tính vào hạn mức ngày của bạn, dù tạo trên web hay qua bot. Số lượt còn lại hôm nay hiện ở góc trên bên phải màn hình.
            </li>
            <li>Việc tốn từ 12 lượt trở lên, bot luôn hỏi xác nhận trước.</li>
            <li>
              Tính giá, lưu báo giá, gửi lại ảnh cũ <B>không tốn lượt</B>.
            </li>
            <li>
              Mỗi bot gửi tối đa <B>{vn(ZALO_BASIC_LIMITS.messagesPerMonth)} tin mỗi tháng</B> (ảnh cũng tính 1 tin). Hết thì bot ngừng gửi.
            </li>
          </Bullets>
        </InfoCard>
        <InfoCard title="Tài khoản và bảo mật">
          <Bullets>
            <li>
              Mỗi người một tài khoản. <B>Không dùng chung</B>, không cho mượn mã ghép nối.
            </li>
            <li>
              Việc bot làm được ghi dưới tên bạn. Lộ mã thì bấm <B>Đổi mã</B> ngay.
            </li>
            <li>
              Sale xem được dữ liệu của người khác nhưng <B>chỉ sửa và thêm</B> cho khách mình phụ trách.
            </li>
            <li>Thấy thiết bị lạ trong Tài khoản của tôi: đăng xuất các thiết bị khác rồi đổi mật khẩu.</li>
          </Bullets>
        </InfoCard>
      </CardGrid>
    </Section>
  );
}

type Trouble = { problem: string; sale: React.ReactNode; admin: React.ReactNode; who: string; adminOnly?: boolean };

const TROUBLES: Trouble[] = [
  {
    problem: "Tag bot nhưng bot im lặng",
    sale: (
      <>
        Kiểm tra bạn đã ghép nối <B>với đúng bot đó</B> chưa, và tin có tag bot chưa. Vẫn im thì báo quản trị viên.
      </>
    ),
    admin: (
      <>
        Kiểm tra lần lượt: (1) công tắc <B>Bật Zalo</B> và <B>Trợ lý nhận lệnh</B>; (2) webhook của bot đã đăng ký; (3) người đó đã ghép nối <B>với đúng bot đó</B>, tài khoản không bị khóa, quyền dùng bot khác “Không dùng bot”; (4) bấm <B>Thử AI</B> ở mục Trợ lý AI.
      </>
    ),
    who: "Sale, quản trị viên",
  },
  {
    problem: "Bot nói việc này ngoài vai trò của nó",
    sale: "Dùng bot khác của xưởng, hoặc nhờ quản trị viên đổi vai trò bot.",
    admin: (
      <>
        Đổi vai trò bot ở <MenuPath path={["Hệ thống", "Kết nối", "Zalo"]} />, hoặc hướng nhân viên sang bot đúng vai trò.
      </>
    ),
    who: "Quản trị viên",
  },
  {
    problem: "Bot báo mã ghép nối chưa đúng",
    sale: "Xem lại mã ở Tài khoản của tôi. Sai 5 lần phải chờ 1 giờ.",
    admin: (
      <>
        Nhân viên xem lại mã ở Tài khoản của tôi; sai 5 lần phải chờ 1 giờ. Cần thì bấm <B>Đổi mã</B> cho họ ở Nhân viên và quyền.
      </>
    ),
    who: "Sale",
  },
  {
    problem: "Bot trả lời “chưa có thông tin”",
    sale: "Kho kiến thức chưa có bài đó. Câu hỏi đã được ghi lại để quản trị viên bổ sung; đừng tự đoán thay bot.",
    admin: (
      <>
        Kho kiến thức chưa có bài đó, hoặc bài đang ở trạng thái Nháp. Xem “Câu hỏi chưa trả lời được” và viết thêm bài ở <MenuPath path={["Kiến thức", "Thông tin doanh nghiệp"]} />.
      </>
    ),
    who: "Quản trị viên",
  },
  {
    problem: "Gửi ảnh báo lỗi 429",
    sale: null,
    admin: (
      <>
        Bot đã hết hạn mức tin tháng của Zalo (xem số tin đã gửi ở <MenuPath path={["Hệ thống", "Kết nối", "Zalo"]} />). Kết nối thêm bot khác rồi mời vào nhóm, hoặc chờ Zalo làm mới.
      </>
    ),
    who: "Quản trị viên",
    adminOnly: true,
  },
  {
    problem: "Gửi ảnh báo lỗi 401",
    sale: null,
    admin: (
      <>
        Token của bot sai hoặc đã đổi. Vào <MenuPath path={["Hệ thống", "Kết nối", "Zalo"]} />, bấm nút <B>⋯</B> ở bot đó rồi chọn <B>Kiểm tra token</B>; token đã đổi thì chọn <B>Đổi token</B>.
      </>
    ),
    who: "Quản trị viên",
    adminOnly: true,
  },
  {
    problem: "Nhóm không hiện trong danh sách",
    sale: null,
    admin: "Nhờ một người trong nhóm gõ @tên bot hoặc trả lời tin của bot. Chưa có webhook thì thêm nhóm bằng tay bằng mã nhóm.",
    who: "Quản trị viên",
    adminOnly: true,
  },
  {
    problem: "Bot báo lỗi khi gửi ảnh, hoặc không gửi được",
    sale: "Thường do bot hết hạn mức tin trong tháng hoặc không còn trong nhóm. Báo quản trị viên; trong lúc chờ, tự gửi ảnh từ web.",
    admin: null,
    who: "Quản trị viên",
  },
  {
    problem: "Không copy được ảnh để dán Zalo",
    sale: "Trình duyệt chỉ copy một ảnh mỗi lần. Không được thì dùng nút tải ZIP.",
    admin: "Trình duyệt chỉ copy một ảnh mỗi lần. Không được thì dùng nút tải ZIP.",
    who: "Sale",
  },
  {
    problem: "Hết lượt tạo ảnh trong ngày",
    sale: "Chờ sang ngày mới, hoặc báo quản trị viên tăng hạn mức.",
    admin: (
      <>
        Tăng ô <B>Giới hạn lượt tạo ảnh mỗi sale mỗi ngày</B> ở <MenuPath path={["Hệ thống", "Cấu hình"]} />, hoặc để nhân viên chờ sang ngày mới.
      </>
    ),
    who: "Quản trị viên",
  },
  {
    problem: "Quên mật khẩu",
    sale: "Báo quản trị viên đặt lại mật khẩu tạm, rồi đăng nhập và đặt mật khẩu mới.",
    admin: (
      <>
        Vào <MenuPath path={["Hệ thống", "Người dùng"]} />, bấm <B>Đặt lại mật khẩu</B> ở dòng của người đó, gửi mật khẩu tạm cho họ.
      </>
    ),
    who: "Quản trị viên",
  },
];

export function Troubleshooting({ n, audience }: { n: number; audience: Audience }) {
  const rows = TROUBLES.filter((t) => (audience === "sale" ? !t.adminOnly && t.sale : t.admin));
  return (
    <Section id="su-co" n={n} title="Sự cố thường gặp" lead={audience === "sale" ? "Thử các cách dưới đây trước khi báo quản trị viên." : "Hiện tượng, cách xử lý và ai là người xử lý."}>
      {audience === "sale" ? (
        <GuideTable head={["Hiện tượng", "Bạn làm gì"]} widths={["w-[36%]"]} rows={rows.map((t) => [t.problem, t.sale])} />
      ) : (
        <GuideTable head={["Hiện tượng", "Cách xử lý", "Ai xử lý"]} widths={["w-[26%]", undefined, "w-36"]} rows={rows.map((t) => [t.problem, t.admin, t.who])} />
      )}
    </Section>
  );
}
