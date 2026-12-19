"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, useTransition } from "react";
import { CheckIcon, ImagePlusIcon, Loader2Icon, PlusIcon, RefreshCwIcon, SearchIcon, SparklesIcon, XIcon } from "lucide-react";
import { toast } from "sonner";
import { CHECKER_STYLE, uploadRefImage, type UploadedRef } from "@/components/ref-upload";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { MAX_DESIGN_IMAGES, MAX_DESIGN_MATERIALS, MAX_VARIANTS, MIN_VARIANTS } from "@/lib/design/assign";
import { EXTRA_TEXT_MAX, MIX_NOTE_MAX, MIX_PIECES_MAX, pickPieces, PIECES_PICK_MAX, type Piece } from "@/lib/design/pieces";
import { REF_GROUP_MAX_LOGOS } from "@/lib/prompts/reference";
import { REF_LOGO_DEFAULT_VARIANTS, REF_LOGO_MAX_LOGOS, refLogoImagesPerLogo, validateRefLogoRequest, type RefColorSource } from "@/lib/design/reference";
import { estimateCost, formatCostLabel } from "@/lib/pricing";
import { cn } from "@/lib/utils";
import { createRefLogoSessionsAction, detectSamplePiecesAction } from "../actions";
import type { QuotaInfo } from "../new/sheets-steps";
import { SamplePieces } from "./sample-pieces";

export type RefLogoOption = { id: string; url: string; note: string | null; width?: number; height?: number };
export type RefMaterialOption = { id: string; code: string; name: string; groupName: string; printTech: string; imageUrl: string | null };

const IMAGE_TYPES = "image/jpeg,image/png,image/webp";
const SERVER_UNREACHABLE = "Không gọi được máy chủ: có thể mất mạng, máy chủ đang khởi động lại, hoặc trang này mở từ trước một bản cập nhật. Hãy tải lại trang (F5) rồi bấm lại.";

/** Bỏ dấu, hạ chữ thường để tìm chất liệu theo mã hoặc tên không cần gõ dấu. */
const fold = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/đ/g, "d");

/** Chất liệu của tấm logo: giữ như trong ảnh mẫu, hoặc dùng chất liệu của xưởng. */
type MaterialMode = "sample" | "workshop";

/** Tiêu đề một bước: số thứ tự trong vòng tròn, tên bước và phần ghi chú nhỏ bên phải. */
function StepTitle({ step, done, children, aside }: { step: number; done: boolean; children: React.ReactNode; aside?: React.ReactNode }) {
  return (
    <CardTitle className="flex items-center gap-2.5">
      <span
        className={cn(
          "flex size-6 shrink-0 items-center justify-center rounded-full text-xs font-semibold transition-colors",
          done ? "bg-emerald-600 text-white" : "bg-primary text-primary-foreground",
        )}
        aria-hidden
      >
        {done ? <CheckIcon className="size-3.5" /> : step}
      </span>
      <span className="min-w-0 flex-1">{children}</span>
      {aside && <span className="shrink-0 text-sm font-normal text-muted-foreground">{aside}</span>}
    </CardTitle>
  );
}

/** Một lựa chọn dạng thẻ (bấm cả thẻ để chọn), dùng cho hai cách chọn chất liệu. */
function ChoiceCard({ selected, onSelect, title, hint }: { selected: boolean; onSelect: () => void; title: string; hint: string }) {
  return (
    <button
      type="button"
      onClick={onSelect}
      aria-pressed={selected}
      className={cn(
        "flex items-start gap-3 rounded-lg border p-3 text-left transition-colors",
        selected ? "border-primary bg-primary/5 ring-1 ring-primary" : "hover:bg-muted",
      )}
    >
      <span className={cn("mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-full border", selected ? "border-primary bg-primary text-primary-foreground" : "border-muted-foreground/40")} aria-hidden>
        {selected && <CheckIcon className="size-3" />}
      </span>
      <span className="min-w-0">
        <span className="block text-sm font-medium">{title}</span>
        <span className="block text-xs text-muted-foreground">{hint}</span>
      </span>
    </button>
  );
}

/**
 * Form "Làm logo theo mẫu tham chiếu" (D146). Bố cục hai cột trên màn rộng: bên trái là ba bước chọn (ảnh mẫu, logo cần làm,
 * chất liệu), bên phải là khối tóm tắt luôn nằm trong tầm mắt cùng nút bắt đầu. Mỗi logo ra một phiên riêng; tạo xong chuyển
 * tới phiên của logo đầu tiên. Ảnh mẫu nhận bằng bấm chọn, kéo thả, hoặc dán (Ctrl+V) vì sale thường chép ảnh từ Zalo.
 */
export function RefLogoForm({
  logoId,
  brandId,
  logos: initialLogos,
  materials,
  resolution,
  imageModel,
  quota,
  showCost,
}: {
  /** logo đang chọn ở khung logo: được tick sẵn, cũng là logo dùng để xác định thương hiệu khi tải ảnh lên */
  logoId: string;
  brandId: string;
  /** mọi logo của thương hiệu (mới nhất trước) */
  logos: RefLogoOption[];
  /** chất liệu đang bật và có ảnh tham chiếu */
  materials: RefMaterialOption[];
  resolution: string;
  imageModel: string;
  quota: QuotaInfo;
  showCost: boolean;
}) {
  const router = useRouter();
  const [sample, setSample] = useState<UploadedRef | null>(null);
  const [uploadingSample, setUploadingSample] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [logos, setLogos] = useState(initialLogos);
  const [selectedLogos, setSelectedLogos] = useState<string[]>([logoId]);
  const [uploadingLogo, setUploadingLogo] = useState(false);
  const [materialMode, setMaterialMode] = useState<MaterialMode>("sample");
  const [selectedMaterials, setSelectedMaterials] = useState<string[]>([]);
  const [group, setGroup] = useState("");
  const [search, setSearch] = useState("");
  const [colorFrom, setColorFrom] = useState<RefColorSource>("sample");
  const [variants, setVariants] = useState(REF_LOGO_DEFAULT_VARIANTS);
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  /** các thiết kế AI khoanh được trong ảnh mẫu (D193); chỉ giữ khi có từ hai thiết kế */
  const [sheet, setSheet] = useState<{ pieces: Piece[]; width: number; height: number } | null>(null);
  const [detecting, setDetecting] = useState(false);
  const [picked, setPicked] = useState<number[]>([]);
  const [whole, setWhole] = useState(false);
  const [extraText, setExtraText] = useState("");
  /** key ảnh mẫu đang dùng: câu trả lời về ảnh cũ (đã đổi ảnh khác) thì bỏ */
  const sampleKey = useRef("");
  /** logo đang chọn, để việc tách mẫu (chạy sau khi tải ảnh) gợi ý theo dáng logo mới nhất */
  const logoSizes = useRef<{ width: number; height: number }[]>([]);
  const sampleInput = useRef<HTMLInputElement>(null);
  const logoInput = useRef<HTMLInputElement>(null);

  const groups = useMemo(() => [...new Set(materials.map((m) => m.groupName).filter(Boolean))], [materials]);
  const shownMaterials = useMemo(() => {
    const q = fold(search.trim());
    return materials.filter((m) => (!group || m.groupName === group) && (!q || fold(`${m.code} ${m.name} ${m.printTech}`).includes(q)));
  }, [materials, group, search]);
  const materialById = useMemo(() => new Map(materials.map((m) => [m.id, m])), [materials]);
  const logoById = useMemo(() => new Map(logos.map((l) => [l.id, l])), [logos]);

  // các mẫu đã chọn trong bảng mẫu; từ hai mẫu là ẢNH NHIỀU KIỂU (chất liệu theo mẫu): 2 mẫu chung một ảnh, 3 mẫu mỗi logo một ảnh
  const picking = !!sheet && !whole;
  const chosen = picking ? picked : [];
  const mix = chosen.length >= 2;
  const perLogoImage = chosen.length === PIECES_PICK_MAX;
  // chất liệu thật sự gửi đi: chỉ khi đang ở chế độ "chất liệu của xưởng" (đổi về "như mẫu" thì các ô đã tick được giữ lại để bấm qua lại không mất)
  const usedMaterials = materialMode === "workshop" && !mix ? selectedMaterials : [];
  const needsMaterial = materialMode === "workshop" && !mix && selectedMaterials.length === 0;
  const needsPiece = picking && picked.length === 0;
  const mixImages = selectedLogos.length === 0 ? 0 : (perLogoImage ? selectedLogos.length : 1) * variants;
  const total = mix ? mixImages : selectedLogos.length * refLogoImagesPerLogo(usedMaterials.length, variants);
  const problem =
    selectedLogos.length === 0
      ? null
      : mix
        ? !perLogoImage && selectedLogos.length * chosen.length > MIX_PIECES_MAX
          ? `Chọn 2 mẫu thì các logo vẽ chung một ảnh, tối đa ${REF_GROUP_MAX_LOGOS} logo. Hãy bỏ bớt logo hoặc chọn đủ ${PIECES_PICK_MAX} mẫu.`
          : total > MAX_DESIGN_IMAGES
            ? `Sẽ tạo ${total} ảnh, vượt giới hạn ${MAX_DESIGN_IMAGES} ảnh mỗi lượt. Hãy chọn ít logo hoặc ít phương án hơn.`
            : null
        : validateRefLogoRequest({ logoCount: selectedLogos.length, materialCount: usedMaterials.length, variants });
  const overQuota = quota !== null && total > quota.left;
  const cost = estimateCost(imageModel, Array<string>(total).fill(resolution));
  const busy = pending || uploadingSample || uploadingLogo || detecting;
  const canStart = !!sample && selectedLogos.length > 0 && !needsMaterial && !needsPiece && !problem && !overQuota && !busy;
  /** việc còn thiếu trước khi bấm bắt đầu được (hiện ngay dưới nút) */
  const missing = !sample
    ? "Chưa có ảnh mẫu tham chiếu."
    : detecting
      ? "Đang xem ảnh mẫu..."
      : needsPiece
        ? "Chưa chọn mẫu nào trong bảng mẫu."
        : selectedLogos.length === 0
          ? "Chưa chọn logo nào."
          : needsMaterial
            ? "Chưa chọn chất liệu của xưởng."
            : null;

  useEffect(() => {
    logoSizes.current = selectedLogos.map((id) => ({ width: logoById.get(id)?.width ?? 1, height: logoById.get(id)?.height ?? 1 }));
  }, [selectedLogos, logoById]);

  /** Hỏi máy chủ xem ảnh mẫu có mấy thiết kế; từ hai trở lên thì gợi ý sẵn vài mẫu hợp dáng logo. */
  const findPieces = useCallback(
    async (key: string) => {
      setDetecting(true);
      try {
        const { found } = await detectSamplePiecesAction({ logoId, samplePath: key });
        if (sampleKey.current !== key || !found || found.pieces.length < 2) return;
        setSheet(found);
        setPicked(pickPieces(found.pieces, found, logoSizes.current));
      } catch (e) {
        // không tách được thì dùng nguyên ảnh mẫu như trước
        console.error("Tách mẫu thất bại:", e);
      } finally {
        if (sampleKey.current === key) setDetecting(false);
      }
    },
    [logoId],
  );

  const uploadSample = useCallback(
    async (file: File) => {
      if (!file.type.startsWith("image/")) return setError("Ảnh mẫu phải là file ảnh JPG, PNG hoặc WEBP.");
      setError(null);
      setUploadingSample(true);
      const r = await uploadRefImage(logoId, file);
      setUploadingSample(false);
      if ("error" in r) return setError(r.error);
      setSample(r.image);
      sampleKey.current = r.image.key;
      setSheet(null);
      setPicked([]);
      setWhole(false);
      void findPieces(r.image.key);
    },
    [logoId, findPieces],
  );

  // Dán ảnh (Ctrl+V) ở bất kỳ đâu trên trang = ảnh mẫu. Chỉ bắt khi bảng tạm có ảnh, nên dán chữ vào ô ghi chú vẫn như thường.
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const file = [...(e.clipboardData?.files ?? [])].find((f) => f.type.startsWith("image/"));
      if (!file) return;
      e.preventDefault();
      void uploadSample(file);
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, [uploadSample]);

  function pickSample(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (file) void uploadSample(file);
  }

  function dropSample(e: React.DragEvent) {
    e.preventDefault();
    setDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) void uploadSample(file);
  }

  /** Tải thêm logo cần làm vào chính thương hiệu này (cùng đường tải logo của Trang chính), rồi tick luôn. */
  async function addLogos(e: React.ChangeEvent<HTMLInputElement>) {
    const input = e.target;
    const files = [...(input.files ?? [])];
    if (files.length === 0) return;
    setError(null);
    setUploadingLogo(true);
    const added: RefLogoOption[] = [];
    let failed: string | null = null;
    for (const file of files) {
      try {
        const fd = new FormData();
        fd.set("brandId", brandId);
        fd.set("file", file);
        const res = await fetch("/api/uploads/logo", { method: "POST", body: fd });
        const body = (await res.json().catch(() => ({}))) as { error?: string; logo?: { id: string; url: string; note: string | null; width?: number; height?: number } };
        if (!res.ok || !body.logo) failed = `${file.name}: ${body.error ?? "không tải được logo."}`;
        else added.push({ id: body.logo.id, url: body.logo.url, note: body.logo.note, width: body.logo.width, height: body.logo.height });
      } catch {
        failed = "Mất kết nối tới máy chủ. Vui lòng thử lại.";
      }
    }
    setUploadingLogo(false);
    input.value = "";
    if (added.length > 0) {
      setLogos((cur) => [...added, ...cur]);
      setSelectedLogos((cur) => [...cur, ...added.map((l) => l.id)].slice(0, REF_LOGO_MAX_LOGOS));
      toast.success(`Đã tải ${added.length} logo lên.`);
    }
    if (failed) setError(failed);
  }

  function toggleLogo(id: string) {
    setSelectedLogos((cur) => {
      if (cur.includes(id)) return cur.filter((x) => x !== id);
      if (cur.length >= REF_LOGO_MAX_LOGOS) {
        toast.error(`Một lượt làm tối đa ${REF_LOGO_MAX_LOGOS} logo.`);
        return cur;
      }
      return [...cur, id];
    });
  }

  function togglePiece(index: number) {
    if (!picked.includes(index) && picked.length >= PIECES_PICK_MAX) return void toast.error(`Chọn tối đa ${PIECES_PICK_MAX} mẫu.`);
    setPicked(picked.includes(index) ? picked.filter((x) => x !== index) : [...picked, index]);
  }

  function toggleMaterial(id: string) {
    setSelectedMaterials((cur) => {
      if (cur.includes(id)) return cur.filter((x) => x !== id);
      if (cur.length >= MAX_DESIGN_MATERIALS) {
        toast.error(`Một lượt chọn tối đa ${MAX_DESIGN_MATERIALS} chất liệu.`);
        return cur;
      }
      return [...cur, id];
    });
  }

  function start() {
    if (!sample) return;
    setError(null);
    startTransition(async () => {
      try {
        const pieces = chosen.map((i) => sheet!.pieces[i].box);
        const r = await createRefLogoSessionsAction({ logoIds: selectedLogos, samplePath: sample.key, materialIds: usedMaterials, variants, colorFrom, note, pieces, extraText: mix ? extraText : "" });
        if (r.error || !r.sessionId) return setError(r.error ?? "Không tạo được lượt làm logo.");
        const count = r.sessionIds?.length ?? 1;
        toast.success(count > 1 ? `Đã bắt đầu làm ${count} logo, mỗi logo một phiên. Đang mở phiên đầu tiên...` : "Đã bắt đầu làm logo. Đang chuyển sang màn hình theo dõi tiến độ...");
        router.push(`/sessions/${r.sessionId}`);
      } catch (e) {
        console.error("Bắt đầu làm logo theo mẫu thất bại:", e);
        setError(SERVER_UNREACHABLE);
      }
    });
  }

  return (
    <div className="flex flex-col gap-4">
      {error && (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}

      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_20rem] 2xl:grid-cols-[minmax(0,1fr)_22rem]">
        {/* ---------------- Cột trái: ba bước chọn. Các khối bên trong xếp theo bề rộng THẬT của cột này (container query),
            không theo bề rộng màn hình: cột này hẹp đi khi có thanh bên và khối tóm tắt ---------------- */}
        <div className="@container/steps flex min-w-0 flex-col gap-4">
          <div className="grid gap-4 @xl/steps:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
            <Card>
              <CardHeader>
                <StepTitle step={1} done={!!sample}>
                  Ảnh mẫu tham chiếu
                </StepTitle>
              </CardHeader>
              <CardContent className="flex flex-col gap-2.5">
                <input ref={sampleInput} type="file" accept={IMAGE_TYPES} className="sr-only" onChange={pickSample} aria-label="Chọn ảnh mẫu tham chiếu" />
                <div
                  role="button"
                  tabIndex={0}
                  onClick={() => !uploadingSample && sampleInput.current?.click()}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      sampleInput.current?.click();
                    }
                  }}
                  onDragOver={(e) => {
                    e.preventDefault();
                    setDragging(true);
                  }}
                  onDragLeave={() => setDragging(false)}
                  onDrop={dropSample}
                  aria-label={sample ? "Đổi ảnh mẫu tham chiếu" : "Chọn ảnh mẫu tham chiếu"}
                  className={cn(
                    "group relative flex h-52 w-full cursor-pointer items-center justify-center overflow-hidden rounded-lg border-2 transition-colors focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none",
                    sample ? "border-transparent bg-muted" : "border-dashed text-muted-foreground hover:border-primary hover:text-foreground",
                    dragging && "border-primary bg-primary/5 text-foreground",
                  )}
                >
                  {sample ? (
                    <>
                      <img src={sample.url} alt="Ảnh mẫu tham chiếu" className="size-full object-contain" />
                      <span className="absolute right-2 bottom-2 flex items-center gap-1.5 rounded-full bg-black/65 px-3 py-1.5 text-xs font-medium text-white opacity-90 transition-opacity group-hover:opacity-100">
                        <RefreshCwIcon className="size-3.5" /> Đổi ảnh
                      </span>
                    </>
                  ) : (
                    <span className="flex flex-col items-center gap-2 px-4 text-center text-sm">
                      <ImagePlusIcon className="size-8" />
                      <span className="font-medium">Bấm để chọn, kéo thả hoặc dán ảnh (Ctrl+V)</span>
                    </span>
                  )}
                  {uploadingSample && (
                    <span className="absolute inset-0 flex items-center justify-center gap-2 bg-background/80 text-sm font-medium text-foreground">
                      <Loader2Icon className="size-5 animate-spin" /> Đang tải lên...
                    </span>
                  )}
                </div>
                <p className="text-xs text-muted-foreground">
                  Ảnh chụp rõ một mẫu logo thành phẩm khách thích (nhãn dệt, miếng thêu, patch cao su...). AI học cách làm của mẫu, không chép hình và chữ trên mẫu. JPG, PNG, WEBP, tối đa
                  15MB.
                </p>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <StepTitle step={2} done={selectedLogos.length > 0} aside={`Đã chọn ${selectedLogos.length}/${REF_LOGO_MAX_LOGOS}`}>
                  Logo cần làm
                </StepTitle>
              </CardHeader>
              <CardContent className="flex flex-col gap-2.5">
                <input ref={logoInput} type="file" accept={`${IMAGE_TYPES},image/svg+xml`} multiple className="sr-only" onChange={addLogos} aria-label="Tải thêm logo cần làm" />
                <ul className="grid grid-cols-[repeat(auto-fill,minmax(5.25rem,1fr))] gap-2">
                  {logos.map((l) => {
                    const on = selectedLogos.includes(l.id);
                    return (
                      <li key={l.id}>
                        <button
                          type="button"
                          onClick={() => toggleLogo(l.id)}
                          aria-pressed={on}
                          title={l.note ?? undefined}
                          className={cn("relative flex aspect-square w-full items-center justify-center overflow-hidden rounded-lg border p-1.5 transition-colors", on ? "border-primary ring-2 ring-primary" : "opacity-80 hover:border-primary hover:opacity-100")}
                          style={CHECKER_STYLE}
                        >
                          <img src={l.url} alt={l.note ?? "Logo"} className="max-h-full max-w-full object-contain" loading="lazy" />
                          {on && (
                            <span className="absolute top-1 right-1 flex size-5 items-center justify-center rounded-full bg-primary text-primary-foreground">
                              <CheckIcon className="size-3" />
                            </span>
                          )}
                        </button>
                      </li>
                    );
                  })}
                  <li>
                    <button
                      type="button"
                      onClick={() => logoInput.current?.click()}
                      disabled={uploadingLogo || pending}
                      className="flex aspect-square w-full flex-col items-center justify-center gap-1 rounded-lg border-2 border-dashed text-xs text-muted-foreground transition-colors hover:border-primary hover:text-foreground disabled:opacity-60"
                    >
                      {uploadingLogo ? <Loader2Icon className="size-5 animate-spin" /> : <PlusIcon className="size-5" />}
                      {uploadingLogo ? "Đang tải..." : "Tải thêm logo"}
                    </button>
                  </li>
                </ul>
                <p className="text-xs text-muted-foreground">Bấm để chọn hoặc bỏ chọn logo của thương hiệu này. {mix ? "Các ảnh nằm chung một phiên kết quả." : "Mỗi logo ra một phiên kết quả riêng."}</p>
              </CardContent>
            </Card>
          </div>

          {detecting && (
            <p className="flex items-center gap-2 text-sm text-muted-foreground" role="status">
              <Loader2Icon className="size-4 animate-spin" /> Đang xem ảnh mẫu có mấy thiết kế...
            </p>
          )}
          {sheet && sample && <SamplePieces url={sample.url} pieces={sheet.pieces} picked={picked} whole={whole} onToggle={togglePiece} onWhole={setWhole} />}

          <Card>
            <CardHeader>
              <StepTitle step={3} done={!needsMaterial} aside={materialMode === "workshop" && !mix ? `Đã chọn ${selectedMaterials.length}/${MAX_DESIGN_MATERIALS}` : undefined}>
                Chất liệu của tấm logo
              </StepTitle>
            </CardHeader>
            <CardContent className="flex flex-col gap-3">
              <div className="grid gap-2 @lg/steps:grid-cols-2">
                <ChoiceCard selected={materialMode === "sample" || mix} onSelect={() => setMaterialMode("sample")} title="Giữ chất liệu như mẫu" hint={mix ? "AI làm đúng chất liệu trong từng mẫu đã chọn." : "AI làm đúng chất liệu trong ảnh mẫu. Ra 1 ảnh mỗi logo."} />
                <ChoiceCard
                  selected={materialMode === "workshop" && !mix}
                  onSelect={() => (mix ? void toast.info("Muốn dùng chất liệu của xưởng thì chỉ chọn một mẫu.") : setMaterialMode("workshop"))}
                  title="Dùng chất liệu của xưởng"
                  hint={materials.length === 0 ? "Chưa có chất liệu nào đang bật và có ảnh tham chiếu." : "Mỗi chất liệu ra một ảnh, kiểu dáng vẫn theo mẫu."}
                />
              </div>

              {materialMode === "sample" || mix ? (
                <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                  <span className="text-sm font-medium">Màu của logo thành phẩm</span>
                  <div className="inline-flex rounded-lg border p-0.5" role="group" aria-label="Màu của logo thành phẩm">
                    {(
                      [
                        ["sample", "Theo mẫu"],
                        ["logo", "Theo logo của khách"],
                      ] as const
                    ).map(([value, title]) => (
                      <button
                        key={value}
                        type="button"
                        onClick={() => setColorFrom(value)}
                        aria-pressed={colorFrom === value}
                        className={cn("rounded-md px-3 py-1.5 text-sm transition-colors", colorFrom === value ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground")}
                      >
                        {title}
                      </button>
                    ))}
                  </div>
                  <span className="text-xs text-muted-foreground">
                    {colorFrom === "sample" ? "Lấy bảng màu của ảnh mẫu (nền, hình, viền), ghép vào logo của khách." : "Giữ màu logo của khách; chất liệu và cách làm vẫn theo mẫu."}
                  </span>
                </div>
              ) : materials.length === 0 ? (
                <p className="text-sm text-muted-foreground">Chưa có chất liệu nào dùng được. Bạn vẫn làm được logo bằng cách giữ chất liệu như mẫu.</p>
              ) : (
                <>
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="relative w-full sm:w-64">
                      <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
                      <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Tìm theo mã hoặc tên" className="h-9 pl-8" aria-label="Tìm chất liệu" />
                    </div>
                    {groups.length > 1 &&
                      ["", ...groups].map((g) => (
                        <button
                          key={g || "all"}
                          type="button"
                          onClick={() => setGroup(g)}
                          className={cn("rounded-full border px-3 py-1 text-sm transition-colors", group === g ? "border-primary bg-primary text-primary-foreground" : "hover:bg-muted")}
                        >
                          {g || "Tất cả"}
                        </button>
                      ))}
                  </div>

                  {selectedMaterials.length > 0 && (
                    <ul className="flex flex-wrap items-center gap-1.5" aria-label="Chất liệu đã chọn">
                      {selectedMaterials.map((id) => {
                        const m = materialById.get(id);
                        return (
                          <li key={id} className="flex items-center gap-1 rounded-full border border-primary/40 bg-primary/5 py-0.5 pr-0.5 pl-2.5 text-xs font-medium">
                            <span className="max-w-40 truncate" title={m ? `${m.code} - ${m.name}` : undefined}>
                              {m?.code}
                            </span>
                            <button type="button" onClick={() => toggleMaterial(id)} className="rounded-full p-1 text-muted-foreground hover:bg-muted hover:text-foreground" aria-label={`Bỏ ${m?.code ?? "chất liệu"}`}>
                              <XIcon className="size-3" />
                            </button>
                          </li>
                        );
                      })}
                      <li>
                        <button type="button" onClick={() => setSelectedMaterials([])} className="px-1.5 text-xs text-muted-foreground underline underline-offset-2 hover:text-foreground">
                          Bỏ hết
                        </button>
                      </li>
                    </ul>
                  )}

                  {shownMaterials.length === 0 ? (
                    <p className="rounded-lg border py-8 text-center text-sm text-muted-foreground">Không có chất liệu nào khớp.</p>
                  ) : (
                    <ul className="grid max-h-80 grid-cols-1 gap-1.5 overflow-y-auto rounded-lg border bg-muted/30 p-1.5 @md/steps:grid-cols-2 @3xl/steps:grid-cols-3">
                      {shownMaterials.map((m) => {
                        const on = selectedMaterials.includes(m.id);
                        return (
                          <li key={m.id}>
                            <button
                              type="button"
                              onClick={() => toggleMaterial(m.id)}
                              aria-pressed={on}
                              title={`${m.code} - ${m.name}`}
                              className={cn("flex w-full items-center gap-2 rounded-md border bg-card p-1.5 text-left transition-colors", on ? "border-primary ring-1 ring-primary" : "hover:border-primary/60")}
                            >
                              {m.imageUrl ? <img src={m.imageUrl} alt="" className="size-10 shrink-0 rounded border object-cover" loading="lazy" /> : <span className="size-10 shrink-0 rounded border bg-muted" />}
                              <span className="min-w-0 flex-1 leading-tight">
                                <span className="block truncate text-sm font-medium">{m.code}</span>
                                <span className="block truncate text-xs text-muted-foreground">{m.name}</span>
                              </span>
                              <span className={cn("flex size-5 shrink-0 items-center justify-center rounded-full border", on ? "border-primary bg-primary text-primary-foreground" : "border-muted-foreground/30")} aria-hidden>
                                {on && <CheckIcon className="size-3" />}
                              </span>
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </>
              )}
            </CardContent>
          </Card>
        </div>

        {/* ---------------- Cột phải: tóm tắt và nút bắt đầu, luôn nằm trong tầm mắt trên màn rộng ---------------- */}
        <Card className="xl:sticky xl:top-18">
          <CardHeader>
            <CardTitle>Tóm tắt</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            <dl className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-3 gap-y-2.5 text-sm">
              <dt className="text-muted-foreground">Ảnh mẫu</dt>
              <dd>
                {sample ? (
                  <img src={sample.url} alt="Ảnh mẫu đã chọn" className="size-11 rounded-md border bg-muted object-cover" />
                ) : (
                  <span className="text-muted-foreground">Chưa có</span>
                )}
              </dd>
              <dt className="text-muted-foreground">Logo</dt>
              <dd>
                {selectedLogos.length === 0 ? (
                  <span className="text-muted-foreground">Chưa chọn</span>
                ) : (
                  <span className="flex flex-wrap gap-1.5">
                    {selectedLogos.map((id) => (
                      <span key={id} className="flex size-11 items-center justify-center overflow-hidden rounded-md border p-0.5" style={CHECKER_STYLE}>
                        <img src={logoById.get(id)?.url} alt="Logo đã chọn" className="max-h-full max-w-full object-contain" />
                      </span>
                    ))}
                  </span>
                )}
              </dd>
              <dt className="self-start text-muted-foreground">Chất liệu</dt>
              <dd>
                {materialMode === "sample" || mix ? (
                  <>Như mẫu, màu theo {colorFrom === "logo" ? "logo của khách" : "mẫu"}</>
                ) : usedMaterials.length === 0 ? (
                  <span className="text-muted-foreground">Chưa chọn</span>
                ) : (
                  usedMaterials.map((id) => materialById.get(id)?.code).join(", ")
                )}
              </dd>
            </dl>

            <div className="flex flex-col gap-3 border-t pt-4">
              {mix && (
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="ref-extra-text">Chữ phụ trên nhãn (không bắt buộc)</Label>
                  <Input id="ref-extra-text" value={extraText} onChange={(e) => setExtraText(e.target.value)} maxLength={EXTRA_TEXT_MAX} placeholder="Ví dụ: PREMIUM QUALITY · SINCE 2020" />
                  <p className="text-xs text-muted-foreground">Điền vào các dòng nhỏ của mẫu. Để trống thì AI thay bằng nét kẻ, sọc.</p>
                </div>
              )}
              <div className="flex items-center justify-between gap-3">
                <Label htmlFor="ref-variants">Số phương án</Label>
                <NativeSelect id="ref-variants" value={variants} onChange={(e) => setVariants(Number(e.target.value))} className="h-9 w-36">
                  {Array.from({ length: MAX_VARIANTS - MIN_VARIANTS + 1 }, (_, i) => MIN_VARIANTS + i).map((n) => (
                    <option key={n} value={n}>
                      {n} phương án
                    </option>
                  ))}
                </NativeSelect>
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="ref-note">Ghi chú thêm (không bắt buộc)</Label>
                <Textarea id="ref-note" value={note} onChange={(e) => setNote(e.target.value)} rows={2} maxLength={mix ? MIX_NOTE_MAX : 1000} placeholder="Ví dụ: giữ viền chỉ như mẫu, nền xanh than" />
              </div>
            </div>

            <div className="flex flex-col gap-1 border-t pt-4">
              <p className="flex items-baseline justify-between gap-2">
                <span className="text-sm text-muted-foreground">Sẽ tạo</span>
                <span className="text-2xl font-semibold tabular-nums">{total} ảnh</span>
              </p>
              <p className="text-right text-xs text-muted-foreground">
                {!mix
                  ? `${selectedLogos.length} logo × ${Math.max(1, usedMaterials.length)} chất liệu × ${variants} phương án`
                  : perLogoImage
                    ? `${selectedLogos.length} logo, mỗi logo một ảnh ${chosen.length} mẫu × ${variants} phương án`
                    : `${selectedLogos.length} logo × ${chosen.length} mẫu trong một ảnh × ${variants} phương án`}
              </p>
              {(showCost || quota) && (
                <p className="text-right text-xs">
                  {showCost && total > 0 && <span className="text-amber-700">{formatCostLabel(cost)}</span>}
                  {showCost && total > 0 && quota && <span className="text-muted-foreground"> · </span>}
                  {quota && <span className="text-muted-foreground">còn {quota.left} lượt hôm nay</span>}
                </p>
              )}
            </div>

            {problem && (
              <Alert variant="destructive">
                <AlertDescription>{problem}</AlertDescription>
              </Alert>
            )}
            {overQuota && (
              <Alert variant="destructive">
                <AlertDescription>
                  Bạn còn {quota!.left} lượt nhưng cần {total} lượt. Hãy chọn ít logo, ít chất liệu hoặc ít phương án hơn.
                </AlertDescription>
              </Alert>
            )}

            <div className="flex flex-col gap-2">
              <Button type="button" className="h-12 w-full text-base" onClick={start} disabled={!canStart}>
                {pending ? <Loader2Icon className="animate-spin" /> : <SparklesIcon />}
                {pending ? "Đang bắt đầu..." : "Bắt đầu làm logo"}
              </Button>
              {missing && !pending && <p className="text-center text-xs text-muted-foreground">{missing}</p>}
              {pending && (
                <div className="relative h-2 w-full overflow-hidden rounded-full bg-muted" role="status" aria-label="Đang gửi yêu cầu">
                  <div className="absolute inset-y-0 w-1/3 animate-[indeterminate_1.2s_ease-in-out_infinite] rounded-full bg-primary" />
                </div>
              )}
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
