import type { Metadata } from "next";
import Link from "next/link";
import { AdminSetup, BotInGroup, BotPrivate, FirstLogin, GUIDE_UPDATED, Notes, Overview, Pairing, Permissions, Troubleshooting, WebTasks } from "@/components/guide/sections";
import { GuideShell, Note, RolePill, type TocItem } from "@/components/guide/ui";

/**
 * Trang hướng dẫn CÔNG KHAI cho quản trị viên và người hướng dẫn: không cần đăng nhập (đường /huong-dan được proxy.ts bỏ qua),
 * không cho máy tìm kiếm lập chỉ mục. Bản đầy đủ: phân quyền, cài đặt lần đầu, và toàn bộ phần của sale để hướng dẫn lại.
 * Nội dung nằm ở components/guide/sections.tsx (dùng chung với /huong-dan/sale).
 */
export const metadata: Metadata = {
  title: "Hướng dẫn cho quản trị viên",
  description: "Hướng dẫn đầy đủ: phân quyền, tạo tài khoản, tạo và kết nối bot Zalo, dùng bot trong nhóm và thao tác trên hệ thống.",
  robots: { index: false, follow: false },
};

const toc: TocItem[] = [
  { id: "tong-quan", label: "Đọc trong 1 phút" },
  { id: "phan-quyen", label: "Ai được xem gì, làm gì" },
  { id: "cai-dat", label: "Cài đặt lần đầu" },
  { id: "dang-nhap", label: "Đăng nhập lần đầu" },
  { id: "ghep-noi", label: "Ghép nối Zalo" },
  { id: "bot-trong-nhom", label: "Ra lệnh cho bot trong nhóm" },
  { id: "nhan-rieng", label: "Nhắn riêng cho bot" },
  { id: "tren-web", label: "Thao tác trên web" },
  { id: "luu-y", label: "Lưu ý khi sử dụng" },
  { id: "su-co", label: "Sự cố thường gặp" },
];

export default function AdminGuidePage() {
  return (
    <GuideShell
      eyebrow="Hướng dẫn sử dụng · Bản đầy đủ"
      title="Hướng dẫn cho quản trị viên"
      lead="Từ tạo tài khoản, tạo và kết nối bot Zalo, tới cách nhân viên dùng bot trong nhóm khách và thao tác trên hệ thống."
      meta={
        <>
          <span>Dành cho</span>
          <RolePill role="admin" />
          <span>và người hướng dẫn</span>
          <span aria-hidden="true">·</span>
          <span>Cập nhật {GUIDE_UPDATED}</span>
        </>
      }
      toc={toc}
      other={{ href: "/huong-dan/sale", label: "Bản rút gọn cho Sale" }}
    >
      <Overview n={1} />
      <Permissions n={2} audience="admin" />
      <AdminSetup n={3} />
      <Note tone="info" title="Từ mục 4 là phần việc hằng ngày của Sale.">
        Quản trị viên cần nắm để hướng dẫn lại. Sale có trang riêng, gồm các mục này và phần tạo bot trên Zalo:{" "}
        <Link href="/huong-dan/sale" className="font-medium underline underline-offset-4">
          Hướng dẫn cho Sale
        </Link>
        .
      </Note>
      <FirstLogin n={4} />
      <Pairing n={5} />
      <BotInGroup n={6} />
      <BotPrivate n={7} />
      <WebTasks n={8} />
      <Notes n={9} />
      <Troubleshooting n={10} audience="admin" />
    </GuideShell>
  );
}
