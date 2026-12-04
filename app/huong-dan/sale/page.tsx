import type { Metadata } from "next";
import { BotInGroup, BotPrivate, CreateBot, FirstLogin, GUIDE_UPDATED, Notes, Overview, Pairing, Permissions, Troubleshooting, WebTasks } from "@/components/guide/sections";
import { GuideShell, RolePill, type TocItem } from "@/components/guide/ui";

/**
 * Trang hướng dẫn CÔNG KHAI cho sale: không cần đăng nhập (đường /huong-dan được proxy.ts bỏ qua), không cho máy tìm kiếm lập
 * chỉ mục. Chỉ gồm những phần sale cần: quyền của mình, đăng nhập, tạo bot trên Zalo, ghép nối Zalo, dùng bot, thao tác trên
 * web, lưu ý. Nội dung nằm ở components/guide/sections.tsx (dùng chung với /huong-dan/quan-tri).
 */
export const metadata: Metadata = {
  title: "Hướng dẫn cho Sale",
  description: "Hướng dẫn rút gọn cho sale: đăng nhập, tạo bot trên Zalo, ghép nối Zalo, ra lệnh cho bot trong nhóm khách và thao tác trên hệ thống.",
  robots: { index: false, follow: false },
};

const toc: TocItem[] = [
  { id: "tong-quan", label: "Đọc trong 1 phút" },
  { id: "phan-quyen", label: "Bạn được xem gì, làm gì" },
  { id: "dang-nhap", label: "Đăng nhập lần đầu" },
  { id: "tao-bot", label: "Tạo bot trên Zalo" },
  { id: "ghep-noi", label: "Ghép nối Zalo" },
  { id: "bot-trong-nhom", label: "Ra lệnh cho bot trong nhóm" },
  { id: "nhan-rieng", label: "Nhắn riêng cho bot" },
  { id: "tren-web", label: "Thao tác trên web" },
  { id: "luu-y", label: "Lưu ý khi sử dụng" },
  { id: "su-co", label: "Sự cố thường gặp" },
];

export default function SaleGuidePage() {
  return (
    <GuideShell
      eyebrow="Hướng dẫn sử dụng · Bản rút gọn"
      title="Hướng dẫn cho Sale"
      lead="Đăng nhập, tạo bot và ghép nối Zalo một lần, rồi dùng bot và web để làm ảnh mẫu, báo giá và gửi cho khách."
      meta={
        <>
          <span>Dành cho</span>
          <RolePill role="sale" />
          <span aria-hidden="true">·</span>
          <span>Cập nhật {GUIDE_UPDATED}</span>
        </>
      }
      toc={toc}
      other={{ href: "/huong-dan/quan-tri", label: "Bản đầy đủ cho quản trị viên" }}
    >
      <Overview n={1} />
      <Permissions n={2} audience="sale" />
      <FirstLogin n={3} />
      <CreateBot n={4} />
      <Pairing n={5} />
      <BotInGroup n={6} />
      <BotPrivate n={7} />
      <WebTasks n={8} />
      <Notes n={9} />
      <Troubleshooting n={10} audience="sale" />
    </GuideShell>
  );
}
