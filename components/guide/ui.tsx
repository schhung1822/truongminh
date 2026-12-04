import Image from "next/image";
import Link from "next/link";
import { ArrowRightIcon, ListIcon } from "lucide-react";
import logo from "@/public/images/logo_truongminh.png";
import { cn } from "@/lib/utils";

/**
 * Các mảnh giao diện của hai trang hướng dẫn công khai (/huong-dan/quan-tri và /huong-dan/sale). Kiểu dáng theo trang
 * Chính sách quyền riêng tư (app/privacy-policy): đầu trang tối, nội dung trong khung trắng, mục lục dính bên trái.
 * Tất cả là component máy chủ, không có tương tác nên không cần "use client".
 */

export type TocItem = { id: string; label: string };

export function GuideShell({
  eyebrow,
  title,
  lead,
  meta,
  toc,
  other,
  children,
}: {
  eyebrow: string;
  title: string;
  lead: string;
  /** dòng nhỏ dưới phần mở đầu: đối tượng đọc, ngày cập nhật */
  meta: React.ReactNode;
  toc: TocItem[];
  /** liên kết sang trang hướng dẫn còn lại */
  other: { href: string; label: string };
  children: React.ReactNode;
}) {
  return (
    <main className="min-h-screen bg-[#f5f5f3] text-neutral-950">
      <header className="border-b border-white/10 bg-neutral-950 text-white">
        <div className="mx-auto flex w-full max-w-6xl items-center justify-between gap-3 px-5 py-4 sm:px-8">
          <Link href="/login" aria-label="Trường Minh, tới trang đăng nhập" className="rounded-md focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-white">
            <Image src={logo} alt="Trường Minh" priority className="h-10 w-auto sm:h-12" />
          </Link>
          <div className="flex items-center gap-2">
            <Link href={other.href} className="hidden rounded-full px-3 py-2 text-sm font-medium text-white/65 transition-colors hover:text-white sm:inline-flex">
              {other.label}
            </Link>
            <Link
              href="/login"
              className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/5 px-4 py-2 text-sm font-medium text-white/85 transition-colors hover:bg-white/10 hover:text-white"
            >
              Đăng nhập
              <ArrowRightIcon className="size-4" aria-hidden="true" />
            </Link>
          </div>
        </div>
      </header>

      <section className="relative overflow-hidden bg-neutral-950 pb-24 pt-12 text-white sm:pb-28 sm:pt-16">
        <div aria-hidden="true" className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_1px_1px,rgba(255,255,255,0.08)_1px,transparent_0)] [background-size:24px_24px] [mask-image:linear-gradient(to_bottom,black,transparent_80%)]" />
        <div aria-hidden="true" className="pointer-events-none absolute -right-32 -top-40 size-[32rem] rounded-full bg-[#d21628]/20 blur-3xl" />
        <div className="relative mx-auto w-full max-w-6xl px-5 sm:px-8">
          <p className="text-xs font-semibold tracking-[0.2em] text-[#f06a77] uppercase">{eyebrow}</p>
          <h1 className="mt-3 max-w-3xl text-3xl font-bold tracking-tight sm:text-5xl">{title}</h1>
          <p className="mt-5 max-w-2xl text-base leading-7 text-white/65 sm:text-lg">{lead}</p>
          <div className="mt-6 flex flex-wrap items-center gap-x-3 gap-y-2 text-sm text-white/50">{meta}</div>
          <Link href={other.href} className="mt-5 inline-flex items-center gap-1.5 text-sm font-medium text-white/75 underline decoration-white/30 underline-offset-4 hover:text-white sm:hidden">
            {other.label}
            <ArrowRightIcon className="size-3.5" aria-hidden="true" />
          </Link>
        </div>
      </section>

      <div className="mx-auto grid w-full max-w-6xl gap-8 px-5 pb-16 sm:px-8 lg:grid-cols-[15rem_minmax(0,1fr)] lg:gap-10">
        <aside className="relative -mt-12 hidden lg:block">
          <nav aria-label="Mục lục" className="sticky top-6 rounded-2xl border border-neutral-200 bg-white p-5 shadow-sm">
            <p className="mb-4 text-xs font-semibold tracking-[0.14em] text-neutral-400 uppercase">Trong trang này</p>
            <ol className="space-y-2.5">
              {toc.map((item, i) => (
                <li key={item.id}>
                  <a href={`#${item.id}`} className="flex gap-2 text-sm leading-5 text-neutral-500 transition-colors hover:text-[#d21628]">
                    <span className="w-4 shrink-0 text-neutral-400 tabular-nums">{i + 1}</span>
                    {item.label}
                  </a>
                </li>
              ))}
            </ol>
          </nav>
        </aside>

        <article className="relative -mt-12 min-w-0 rounded-3xl border border-neutral-200 bg-white px-5 py-8 shadow-sm sm:px-9 sm:py-11 lg:px-12">
          <details className="group mb-8 rounded-2xl border border-neutral-200 bg-neutral-50 px-4 py-3 lg:hidden">
            <summary className="flex cursor-pointer list-none items-center gap-2 text-sm font-semibold text-neutral-800 [&::-webkit-details-marker]:hidden">
              <ListIcon className="size-4 text-[#d21628]" aria-hidden="true" />
              Mục lục
              <span className="ml-auto text-xs font-normal text-neutral-400 group-open:hidden">bấm để mở</span>
            </summary>
            <ol className="mt-3 space-y-2 border-t border-neutral-200 pt-3">
              {toc.map((item, i) => (
                <li key={item.id}>
                  <a href={`#${item.id}`} className="flex gap-2 text-sm leading-5 text-neutral-600">
                    <span className="w-4 shrink-0 text-neutral-400 tabular-nums">{i + 1}</span>
                    {item.label}
                  </a>
                </li>
              ))}
            </ol>
          </details>
          <div className="space-y-10">{children}</div>
        </article>
      </div>

      <footer className="mx-auto w-full max-w-6xl px-5 pb-12 text-center text-xs text-neutral-400 sm:px-8">Tài liệu hướng dẫn nội bộ của Xưởng Trường Minh.</footer>
    </main>
  );
}

export function Section({ id, n, title, lead, children }: { id: string; n: number; title: string; lead?: string; children: React.ReactNode }) {
  return (
    <section id={id} className="scroll-mt-6 border-t border-neutral-200 pt-10 first:border-t-0 first:pt-0">
      <div className="flex items-start gap-3.5">
        <span aria-hidden="true" className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-[#d21628] text-lg font-bold text-white">
          {n}
        </span>
        <div className="min-w-0">
          <h2 className="text-xl font-semibold tracking-tight text-neutral-950 sm:text-2xl">{title}</h2>
          {lead && <p className="mt-1 text-[15px] leading-6 text-neutral-500">{lead}</p>}
        </div>
      </div>
      <div className="mt-6 space-y-4 text-[15px] leading-7 text-neutral-700">{children}</div>
    </section>
  );
}

/** Tiêu đề nhỏ trong một mục; `badge` là nhãn kiểu "Bước 1". */
export function SubHead({ badge, children, id }: { badge?: string; children: React.ReactNode; id?: string }) {
  return (
    <h3 id={id} className="flex scroll-mt-6 flex-wrap items-center gap-2.5 pt-4 text-[17px] font-semibold text-neutral-950 first:pt-0">
      {badge && <span className="rounded-full bg-neutral-950 px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap text-white">{badge}</span>}
      {children}
    </h3>
  );
}

/** Danh sách các bước có số tròn đỏ. Con trực tiếp phải là <li>. */
export function Steps({ children }: { children: React.ReactNode }) {
  return (
    <ol className="space-y-2.5 [counter-reset:step] [&>li]:relative [&>li]:pl-9 [&>li]:[counter-increment:step] [&>li]:before:absolute [&>li]:before:top-[0.2rem] [&>li]:before:left-0 [&>li]:before:flex [&>li]:before:size-6 [&>li]:before:items-center [&>li]:before:justify-center [&>li]:before:rounded-full [&>li]:before:bg-[#d21628] [&>li]:before:text-xs [&>li]:before:font-bold [&>li]:before:text-white [&>li]:before:content-[counter(step)]">
      {children}
    </ol>
  );
}

export function Bullets({ children }: { children: React.ReactNode }) {
  return <ul className="list-disc space-y-1.5 pl-5 marker:text-[#d21628]">{children}</ul>;
}

/** Chữ cần nhấn. */
export function B({ children }: { children: React.ReactNode }) {
  return <strong className="font-semibold text-neutral-950">{children}</strong>;
}

/** Câu lệnh hoặc dòng chữ nhắn cho bot. */
export function Cmd({ children }: { children: React.ReactNode }) {
  return <code className="rounded-md border border-neutral-200 bg-neutral-100 px-1.5 py-0.5 font-[ui-monospace,SFMono-Regular,Menlo,Consolas,monospace] text-[0.86em] break-words text-neutral-900">{children}</code>;
}

/** Đường đi trong menu: Hệ thống › Người dùng. */
export function MenuPath({ path }: { path: string[] }) {
  return <strong className="font-semibold text-neutral-950">{path.join(" › ")}</strong>;
}

const NOTE_TONE = {
  warn: "border-amber-300 bg-amber-50 text-amber-950",
  danger: "border-[#d21628]/25 bg-[#d21628]/[0.06] text-neutral-900",
  info: "border-sky-200 bg-sky-50 text-sky-950",
} as const;

export function Note({ tone = "warn", title, children }: { tone?: keyof typeof NOTE_TONE; title: string; children: React.ReactNode }) {
  return (
    <div className={cn("rounded-xl border px-4 py-3 text-sm leading-6", NOTE_TONE[tone])}>
      <strong className="font-semibold">{title}</strong> {children}
    </div>
  );
}

const ROLE_PILL = {
  admin: ["Quản trị viên", "bg-[#d21628]"],
  mkt: ["Marketing", "bg-emerald-700"],
  sale: ["Sale", "bg-blue-700"],
} as const;

export function RolePill({ role }: { role: keyof typeof ROLE_PILL }) {
  const [label, color] = ROLE_PILL[role];
  return <span className={cn("inline-block rounded-full px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap text-white", color)}>{label}</span>;
}

/** Bảng đơn giản, cuộn ngang được trên điện thoại. `widths` là lớp độ rộng cho từng cột (ví dụ "w-40"). */
export function GuideTable({ head, rows, widths = [], firstBold = true }: { head: React.ReactNode[]; rows: React.ReactNode[][]; widths?: (string | undefined)[]; firstBold?: boolean }) {
  return (
    <div className="overflow-x-auto rounded-xl border border-neutral-200">
      <table className="w-full min-w-[34rem] border-collapse text-left text-sm leading-6">
        <thead>
          <tr className="bg-neutral-950 text-white">
            {head.map((h, i) => (
              <th key={i} scope="col" className={cn("px-3.5 py-2.5 text-[13px] font-semibold", widths[i])}>
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, i) => (
            <tr key={i} className="border-t border-neutral-200 align-top even:bg-neutral-50">
              {row.map((cell, j) => (
                <td key={j} className={cn("px-3.5 py-2.5 text-neutral-700", j === 0 && firstBold && "font-semibold text-neutral-950")}>
                  {cell}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Sơ đồ các bước nối tiếp nhau (hệ thống làm việc thế nào). */
export function Flow({ steps }: { steps: { title: string; text: string; highlight?: boolean }[] }) {
  return (
    <ol className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      {steps.map((s, i) => (
        <li key={s.title} className={cn("rounded-2xl border p-4", s.highlight ? "border-[#d21628]/25 bg-[#d21628]/[0.06]" : "border-neutral-200 bg-neutral-50")}>
          <p className="text-xs font-semibold tracking-wide text-[#d21628] uppercase">Bước {i + 1}</p>
          <p className="mt-1 font-semibold text-neutral-950">{s.title}</p>
          <p className="mt-1 text-sm leading-6 text-neutral-600">{s.text}</p>
        </li>
      ))}
    </ol>
  );
}

/** Các lớp điều kiện phải cùng thỏa (ba lớp quyền của bot), kết thúc bằng một ô kết quả. */
export function Layers({ items, result }: { items: { title: string; text: string }[]; result: string }) {
  return (
    <div className="grid gap-3 md:grid-cols-[repeat(3,minmax(0,1fr))_auto]">
      {items.map((it, i) => (
        <div key={it.title} className="rounded-2xl border border-neutral-200 p-4">
          <p className="text-xs font-semibold tracking-wide text-neutral-400 uppercase">Lớp {i + 1}</p>
          <p className="mt-1 font-semibold text-neutral-950">{it.title}</p>
          <p className="mt-1 text-sm leading-6 text-neutral-600">{it.text}</p>
        </div>
      ))}
      <div className="flex items-center rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-semibold text-emerald-900 md:max-w-36">{result}</div>
    </div>
  );
}

/** Lưới thẻ ghi chú (phần Lưu ý). */
export function CardGrid({ children }: { children: React.ReactNode }) {
  return <div className="grid gap-4 md:grid-cols-2">{children}</div>;
}

export function InfoCard({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="rounded-2xl border border-neutral-200 p-5">
      <h3 className="mb-2.5 text-base font-semibold text-neutral-950">{title}</h3>
      <div className="text-sm leading-6 text-neutral-700">{children}</div>
    </div>
  );
}

/** Hai cột: chữ bên trái, hình bên phải; trên điện thoại xếp chồng. */
export function Split({ children }: { children: React.ReactNode }) {
  return <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,0.9fr)]">{children}</div>;
}

/** Hàng hình: hình nào vắng mặt (chưa có ảnh trên bản đã build) thì hình còn lại tự giãn ra. */
export function FigureRow({ children }: { children: React.ReactNode }) {
  return <div className="flex flex-wrap items-start gap-5 [&>*]:min-w-[16rem] [&>*]:flex-1">{children}</div>;
}

/** Hàng ảnh chụp điện thoại: ba ảnh cạnh nhau, trên điện thoại xếp chồng. */
export function PhoneRow({ children }: { children: React.ReactNode }) {
  return <div className="grid items-start gap-5 sm:grid-cols-3">{children}</div>;
}
