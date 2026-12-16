import type { Metadata } from "next";
import Link from "next/link";
import { ChevronLeftIcon } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { requireUser } from "@/lib/auth/dal";
import { NestTool } from "./nest-tool";

export const metadata: Metadata = { title: "Xếp hình decal" };

export default async function NestPage() {
  await requireUser();
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">Xếp hình decal</h1>
          <p className="text-muted-foreground">Xếp nhiều logo lên một khổ tấm theo đúng hình dạng của từng logo, xuất file cắt cho máy laser và file in khớp tuyệt đối.</p>
        </div>
        <Link href="/quote" className={buttonVariants({ variant: "outline" })}>
          <ChevronLeftIcon />
          Báo giá sản xuất
        </Link>
      </div>
      <NestTool />
    </div>
  );
}
