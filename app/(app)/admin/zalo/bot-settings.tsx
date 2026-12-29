"use client";

import Link from "next/link";
import { useId, useState, useTransition } from "react";
import { ArrowUpDownIcon, Loader2Icon, SparklesIcon } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { chatVendor, VENDOR_LABEL, type ChatVendor } from "@/lib/ai/vendor";
import { DEFAULT_GUEST_DAILY_IMAGES, GUEST_DAILY_IMAGES_MAX } from "@/lib/zalo/personal/commander";
import type { ZaloSettings } from "@/lib/zalo/settings";
import { QuotaPanel } from "../connections/anthropic/quota-panel";
import { StatusPill } from "../connections/status";
import { testChatAction } from "./feature-actions";
import { MasterOffNotice, More, numberChange, SaveButton, SwitchRow, useZaloSettings } from "./settings-kit";

/** Một mục của bản khai năng lực tạo ảnh (lib/zalo/agent/mcp/manifest.ts), rút gọn để hiện cho quản trị viên đọc. */
export type AbilityRow = { name: string; title: string; group: "tao_anh" | "sau_tao_anh" | "tra_cuu" | "dieu_khien"; cost: string };

/** Tình trạng AI lúc mở trang (D207): có gọi thẳng được Claude không, và nhà cung cấp nào đang ngưng vì hết hạn mức hay sai khóa. */
export type AiStatus = {
  keyReady: boolean;
  /** `since` đã đổi sang giờ của xưởng */
  trouble: Partial<Record<ChatVendor, { error: string; since: string }>>;
};

const ABILITY_GROUPS: { key: AbilityRow["group"]; label: string }[] = [
  { key: "tao_anh", label: "Tạo ảnh mới (tốn lượt)" },
  { key: "sau_tao_anh", label: "Việc đi sau một lượt ảnh (không tốn lượt)" },
  { key: "tra_cuu", label: "Tìm việc đã làm (không tốn lượt)" },
  { key: "dieu_khien", label: "Khi chưa làm được ngay" },
];

const ANTHROPIC_HREF = "/admin/connections/anthropic";

/** Model gợi ý cho từng nhà cung cấp. Ô model vẫn gõ được tên khác; dòng đầu là model điền sẵn khi chọn nhà cung cấp. */
const SUGGESTED: Record<ChatVendor, { id: string; note: string }[]> = {
  anthropic: [
    { id: "claude-sonnet-5-6", note: "Cân bằng giữa độ hiểu và giá" },
    { id: "claude-haiku-5-5", note: "Rẻ và nhanh nhất, dễ hiểu nhầm hơn" },
    { id: "claude-opus-5-6", note: "Hiểu kỹ nhất, giá gấp đôi Sonnet" },
  ],
  kie: [{ id: "gpt-5-2", note: "Đã thử chạy được qua kie.ai" }],
};

type Slot = ChatVendor | "none";

/**
 * Một ô chọn bộ não: chọn nhà cung cấp rồi chọn model (có gợi ý, gõ tên khác cũng được). Nhà cung cấp luôn suy ra từ TÊN model
 * (tên bắt đầu bằng "claude-" là Anthropic, còn lại là kie.ai), nên ô chọn bên trái chỉ để điền sẵn một model của bên đó.
 */
function BrainPicker({
  label,
  value,
  onChange,
  allowNone,
  only,
  onTest,
  testing,
}: {
  label: string;
  value: string;
  onChange: (model: string) => void;
  /** có lựa chọn "Không dùng" (để trống) */
  allowNone?: boolean;
  /** chỉ cho chọn model của một nhà cung cấp (bước phân tích chỉ chạy bằng Claude) */
  only?: ChatVendor;
  onTest: (model: string) => void;
  testing: boolean;
}) {
  const id = useId();
  const name = value.trim();
  // ô model đang trống thì giữ lựa chọn gần nhất ở ô nhà cung cấp, để gõ lại tên khác mà ô bên trái không nhảy
  const [picked, setPicked] = useState<Slot>(only ?? (allowNone ? "none" : "kie"));
  const slot: Slot = only ?? (name ? chatVendor(name) : picked);
  const suggestions = slot === "none" ? [] : SUGGESTED[slot];
  const note = suggestions.find((m) => m.id === name)?.note ?? (slot === "anthropic" ? "Gọi thẳng Anthropic" : slot === "kie" ? "Gọi qua kie.ai" : "Bộ não chính lỗi thì bot báo lỗi cho người ra lệnh");

  function pick(next: Slot) {
    setPicked(next);
    onChange(next === "none" ? "" : SUGGESTED[next][0].id);
  }

  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={`${id}-model`}>{label}</Label>
      <div className={`grid gap-2 ${only ? "sm:grid-cols-[minmax(0,1fr)_auto]" : "sm:grid-cols-[11rem_minmax(0,1fr)_auto]"}`}>
        {!only && (
          <NativeSelect aria-label={`${label}: nhà cung cấp`} value={slot} onChange={(e) => pick(e.target.value as Slot)}>
            {allowNone && <option value="none">Không dùng</option>}
            <option value="anthropic">{VENDOR_LABEL.anthropic}</option>
            <option value="kie">{VENDOR_LABEL.kie}</option>
          </NativeSelect>
        )}
        <Input
          id={`${id}-model`}
          list={`${id}-list`}
          value={value}
          onChange={(e) => {
            const next = e.target.value;
            if (next.trim()) setPicked(chatVendor(next));
            onChange(next);
          }}
          maxLength={100}
          disabled={slot === "none"}
          placeholder={slot === "none" ? "Chưa đặt" : "Tên model"}
          autoComplete="off"
          spellCheck={false}
          className="h-10 font-mono"
        />
        <datalist id={`${id}-list`}>
          {suggestions.map((m) => (
            <option key={m.id} value={m.id}>
              {m.note}
            </option>
          ))}
        </datalist>
        <Button type="button" variant="outline" className="h-10" onClick={() => onTest(name)} disabled={testing || !name}>
          {testing ? <Loader2Icon className="animate-spin" /> : <SparklesIcon />}
          Thử
        </Button>
      </div>
      <p className="text-xs text-muted-foreground">{note}</p>
    </div>
  );
}

export function BotSettings({ initial, tokenSet, ai, abilities }: { initial: ZaloSettings; tokenSet: boolean; ai: AiStatus; abilities: AbilityRow[] }) {
  const { v, set, toggle, save, apply, saving, off } = useZaloSettings(initial);
  const [testing, startTesting] = useTransition();

  function testAi(model: string) {
    startTesting(async () => {
      const r = await testChatAction(model);
      if (r.error) toast.error(r.error);
      else toast.success(r.ok ?? "AI trả lời được.");
    });
  }

  const main = v.chatModel.trim();
  const backup = v.chatFallbackModel.trim();
  const mainVendor = chatVendor(main);
  // dự phòng ở nhà cung cấp KHÁC thì mới đỡ được khi bên chính hết hạn mức hoặc sai khóa
  const crossBackup = !!backup && chatVendor(backup) !== mainVendor;
  const usesClaude = mainVendor === "anthropic" || (!!backup && chatVendor(backup) === "anthropic") || v.requestAnalysis;
  const down = ai.trouble[mainVendor];

  return (
    <div className="flex flex-col gap-6">
      <MasterOffNotice enabled={v.enabled} tokenSet={tokenSet} />

      <p className="text-sm text-muted-foreground">
        Bot chỉ làm việc cho nhân viên, không tự nói chuyện với khách. Kiến thức bot dùng nằm ở{" "}
        <Link href="/admin/business" className="underline underline-offset-4">
          Thông tin doanh nghiệp
        </Link>
        .
      </p>

      <Card>
        <CardHeader>
          <CardTitle>Trợ lý nhận lệnh</CardTitle>
          <CardDescription>Nhân viên tag bot trong nhóm hoặc nhắn riêng, nói việc cần làm bằng lời thường: tạo ảnh, tính giá, tra khách, hỏi tiến độ.</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <SwitchRow checked={v.agent} onChange={(c) => toggle("agent", c)} disabled={off} title="Bật trợ lý nhận lệnh" desc="Công tắc chung cho bot Zalo và tài khoản Zalo cá nhân." />
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="agentTagName">Tên gọi chung cho mọi bot</Label>
            <div className="flex flex-wrap gap-2">
              <Input id="agentTagName" value={v.agentTagName} onChange={(e) => set("agentTagName", e.target.value)} maxLength={200} className="h-10 sm:max-w-md" placeholder="Ví dụ: Trợ lý xưởng" />
              <SaveButton onClick={() => save(["agentTagName"])} saving={saving}>
                Lưu
              </SaveButton>
            </div>
            <p className="text-xs text-muted-foreground">Không bắt buộc. Nhiều tên thì cách nhau bằng dấu phẩy.</p>
          </div>
          <SwitchRow
            checked={v.resultAdvice}
            onChange={(c) => toggle("resultAdvice", c)}
            disabled={off}
            title="Tự nhắc lưu ý kỹ thuật kèm ảnh kết quả"
            desc="Giao xong catalog, ảnh thiết kế hay ảnh cách điệu, AI xem logo và ảnh rồi nhắn thêm một lời nhắc ngắn khi mẫu dính một lưu ý của xưởng."
          />
          <p className="-mt-2 text-xs text-muted-foreground">
            Các lưu ý do xưởng tự viết ở{" "}
            <Link href="/admin/business/articles?category=luu-y-ky-thuat" className="underline underline-offset-4">
              Kiến thức xưởng &gt; Lưu ý kỹ thuật khi tư vấn mẫu
            </Link>
            . Chưa có bài nào thì bot không nhắc gì và không tốn thêm lượt AI.
          </p>
          <More>
            <p>Trong nhóm phải @tag bot thì tin mới được coi là lệnh. Bot Zalo cần webhook và nhân viên đã ghép nối; tài khoản Zalo cá nhân cần đã chọn vai trò trợ lý và bật trợ lý ở từng nhóm.</p>
            <p>Bot báo việc sẽ làm rồi làm luôn, ảnh tạo xong gửi lại đúng cuộc chat đó. Bot chỉ hỏi xác nhận trước khi dùng ảnh đã cũ hoặc khi AI chưa chắc. Ảnh tạo tính vào hạn mức của nhân viên ra lệnh.</p>
            <p>Mỗi bot đã có ô &quot;Tên bot trên Zalo&quot; ở trang riêng của nó, thường điền ở đó là đủ. Tên gọi chung chỉ dùng khi muốn mọi bot cùng nhận thêm một tên nữa. Bot chưa có tên nào thì coi mọi tin nhân viên gửi là lệnh.</p>
          </More>
        </CardContent>
      </Card>

      <Card id="bo-nao" className="scroll-mt-6">
        <CardHeader>
          <CardTitle>Bộ não AI</CardTitle>
          <CardDescription>Model đọc lệnh và soạn câu trả lời. Bộ não chính gặp sự cố thì bot tự chuyển sang dự phòng.</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-5">
          {down && (
            <p className="rounded-lg border border-dashed border-red-400 bg-red-50 p-3 text-sm text-red-900">
              <b>
                {VENDOR_LABEL[mainVendor]} đang ngưng nhận từ {down.since}.
              </b>{" "}
              {down.error}{" "}
              {crossBackup ? `Bot đang chạy bằng bộ não dự phòng ${backup}.` : "Chưa có bộ não dự phòng ở nhà cung cấp khác nên người ra lệnh đang nhận câu báo lỗi: đặt dự phòng bên dưới, hoặc đổi bộ não chính."}
            </p>
          )}
          <BrainPicker label="Bộ não chính" value={v.chatModel} onChange={(m) => set("chatModel", m)} onTest={testAi} testing={testing} />
          <BrainPicker label="Bộ não dự phòng" value={v.chatFallbackModel} onChange={(m) => set("chatFallbackModel", m)} allowNone onTest={testAi} testing={testing} />
          {backup && !crossBackup && (
            <p className="text-xs text-amber-700">Dự phòng đang cùng nhà cung cấp với bộ não chính: bên đó hết hạn mức hoặc sai khóa thì cả hai cùng dừng. Nên chọn bên còn lại.</p>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <SaveButton onClick={() => save(["chatModel", "chatFallbackModel"])} saving={saving}>
              Lưu bộ não
            </SaveButton>
            <Button
              type="button"
              variant="outline"
              className="h-10"
              disabled={saving || !main || !backup}
              onClick={() => apply({ chatModel: backup, chatFallbackModel: main }, `Đã đổi chỗ: bộ não chính là ${backup}, dự phòng là ${main}. Có hiệu lực ngay.`)}
            >
              <ArrowUpDownIcon />
              Đổi chỗ chính và dự phòng
            </Button>
          </div>

          {usesClaude && (
            <div className="flex flex-col gap-3 rounded-lg border p-3">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
                <span className="text-sm font-medium">{VENDOR_LABEL.anthropic}</span>
                {ai.trouble.anthropic ? <StatusPill tone="error">Đang ngưng nhận</StatusPill> : ai.keyReady ? <StatusPill tone="ok">Đã có khóa</StatusPill> : <StatusPill tone="off">Chưa có khóa</StatusPill>}
                <Link href={`${ANTHROPIC_HREF}#han-muc`} className="text-sm underline underline-offset-4">
                  Khóa và mức dùng
                </Link>
              </div>
              {ai.keyReady ? (
                <QuotaPanel />
              ) : (
                <p className="text-xs text-muted-foreground">
                  Chưa có khóa Anthropic (hoặc máy chủ đang chạy chế độ AI giả) nên model Claude chưa gọi được. Nhập khóa ở{" "}
                  <Link href={ANTHROPIC_HREF} className="underline underline-offset-4">
                    Kết nối &gt; Claude (Anthropic)
                  </Link>
                  .
                </p>
              )}
            </div>
          )}

          <More label="Tìm hiểu thêm và cài đặt nâng cao">
            <p>
              Bộ não này dùng chung cho trợ lý nhận lệnh, nút AI soạn, kịch bản chăm sóc nhóm, AI chọn chất liệu và cách điệu logo. Tên model bắt đầu bằng &quot;claude-&quot; thì gọi thẳng Anthropic (tính tiền ở tài khoản Anthropic), tên khác
              gọi qua kie.ai.
            </p>
            <p>
              Bot chuyển sang dự phòng khi bộ não chính quá tải, mất kết nối, và khi tài khoản bên đó hết tiền, chạm trần chi tiêu hoặc sai khóa (trường hợp sau chỉ đỡ được nếu dự phòng ở nhà cung cấp khác). Bên chính chạy lại được thì bot tự
              quay về, chậm nhất sau 5 phút. Muốn chủ động dùng bên kia một thời gian thì bấm Đổi chỗ chính và dự phòng.
            </p>
            <p>Bấm Thử trước khi lưu một model mới. Bộ não dự phòng nên là model đã thử chạy được và biết trả lời đúng kiểu như bộ não chính, nếu không bot có thể trả lời lạc.</p>
            <div className="flex flex-col gap-1.5 pt-1 text-foreground sm:max-w-xs">
              <Label htmlFor="contextMessages">Số tin gần nhất AI đọc khi soạn nháp</Label>
              <div className="flex gap-2">
                <Input id="contextMessages" type="number" min={1} max={40} value={v.contextMessages} onChange={numberChange(set, "contextMessages")} className="h-10" />
                <SaveButton onClick={() => save(["contextMessages"])} saving={saving}>
                  Lưu
                </SaveButton>
              </div>
              <p className="text-xs text-muted-foreground">Nhiều hơn thì AI hiểu ngữ cảnh rõ hơn nhưng tốn token hơn.</p>
            </div>
          </More>
        </CardContent>
      </Card>

      <Card id="phan-tich" className="scroll-mt-6">
        <CardHeader>
          <CardTitle>Claude nhìn ảnh trước khi làm</CardTitle>
          <CardDescription>Trong nhóm của Zalo cá nhân, Claude đọc hội thoại và nhìn các ảnh vừa gửi để chọn đúng việc, thiếu thông tin thì hỏi lại.</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          {!ai.keyReady && (
            <p className="rounded-lg border border-dashed border-amber-400 bg-amber-50 p-3 text-sm text-amber-900">
              Chưa có khóa Anthropic (hoặc đang chạy chế độ AI giả) nên bước này chưa chạy, trợ lý đang làm theo cách cũ. Nhập khóa ở{" "}
              <Link href={ANTHROPIC_HREF} className="font-medium underline underline-offset-4">
                Kết nối &gt; Claude (Anthropic)
              </Link>
              .
            </p>
          )}
          <SwitchRow
            checked={v.requestAnalysis}
            onChange={(c) => toggle("requestAnalysis", c)}
            disabled={off}
            title="Phân tích yêu cầu tạo ảnh trước khi làm"
            desc="Mỗi lệnh trong nhóm thêm một lượt hỏi Claude có kèm ảnh, thường 5 đến 20 giây."
          />
          <BrainPicker label="Model phân tích và trò chuyện" value={v.analysisModel} onChange={(m) => set("analysisModel", m)} only="anthropic" onTest={testAi} testing={testing} />
          <SaveButton onClick={() => save(["analysisModel"])} saving={saving}>
            Lưu model
          </SaveButton>
          <div className="flex flex-col gap-1.5 sm:max-w-xs">
            <Label htmlFor="chatDailyMax">Số tin trò chuyện mỗi nhóm mỗi ngày</Label>
            <div className="flex gap-2">
              <Input id="chatDailyMax" type="number" min={0} max={2000} value={v.chatDailyMax} onChange={numberChange(set, "chatDailyMax")} className="h-10" />
              <SaveButton onClick={() => save(["chatDailyMax"])} saving={saving}>
                Lưu
              </SaveButton>
            </div>
            <p className="text-xs text-muted-foreground">Chỉ tính nhóm bật Trò chuyện tự nhiên. Đủ số này thì trợ lý trả lời theo lệnh tới hết ngày. 0 = không giới hạn.</p>
          </div>
          <More>
            <p>Claude đối chiếu lệnh với bản khai năng lực bên dưới để chọn việc và điền tham số. Việc hệ thống không có thì trợ lý nói thật; AI chưa chắc thì trợ lý hỏi xác nhận trước khi tốn lượt.</p>
            <p>Lệnh được chọn vẫn qua đủ các chốt cũ: quyền của người ra lệnh, hạn mức, thư mục khách của nhóm. Lệnh gõ theo mẫu, tin chỉ trả lời &quot;ok&quot; và tin hỏi giá không qua bước này.</p>
            <p>Tắt, hoặc bước này hỏng (Claude lỗi, hết hạn mức), thì trợ lý làm theo cách cũ: bộ não ở thẻ trên tự chọn lệnh, không nhìn ảnh.</p>
            <p>Nhóm bật &quot;Trò chuyện tự nhiên&quot; (Zalo cá nhân &gt; Quản lý nhóm) dùng model này để trả lời và không qua bước phân tích, nên công tắc trên không ảnh hưởng tới nhóm đó.</p>
            <p>
              Model phải là của Claude. Opus hiểu ý và nhìn ảnh kỹ nhất; Sonnet rẻ khoảng một nửa; Haiku rẻ nhất nhưng dễ nhầm ở ca khó (nhiều logo, ảnh mẫu kèm ảnh logo). claude-opus-5-6 cần tài khoản Anthropic để chế độ lưu dữ liệu 30 ngày
              (mặc định).
            </p>
          </More>
          <details className="rounded-lg border p-3 text-sm">
            <summary className="cursor-pointer font-medium">Bản khai năng lực AI đối chiếu ({abilities.length} mục)</summary>
            <div className="mt-3 flex flex-col gap-4">
              {ABILITY_GROUPS.map((g) => (
                <div key={g.key} className="flex flex-col gap-1.5">
                  <p className="text-xs font-medium text-muted-foreground uppercase">{g.label}</p>
                  <ul className="flex flex-col gap-1.5">
                    {abilities
                      .filter((a) => a.group === g.key)
                      .map((a) => (
                        <li key={a.name} className="flex flex-col">
                          <span>
                            {a.title} <span className="font-mono text-xs text-muted-foreground">{a.name}</span>
                          </span>
                          {g.key === "tao_anh" && <span className="text-xs text-muted-foreground">{a.cost}</span>}
                        </li>
                      ))}
                  </ul>
                </div>
              ))}
              <p className="text-xs text-muted-foreground">Việc nào không có trong danh sách này thì trợ lý không tạo được và sẽ nói thật. Nội dung đầy đủ nằm ở lib/zalo/agent/mcp/manifest.ts.</p>
            </div>
          </details>
        </CardContent>
      </Card>

      <Card id="ai-ra-lenh" className="scroll-mt-6">
        <CardHeader>
          <CardTitle>Ai được ra lệnh trong nhóm của Zalo cá nhân</CardTitle>
          <CardDescription>Nhân viên đã ghép nối luôn ra lệnh được. Ở đây chọn quyền cho người chưa ghép nối: khách, quản lý, đồng nghiệp.</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_14rem]">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="groupGuestAccess">Người chưa ghép nối thì</Label>
              <NativeSelect
                id="groupGuestAccess"
                value={v.groupGuestAccess}
                onChange={(e) => set("groupGuestAccess", e.target.value === "NONE" ? "NONE" : e.target.value === "LOOKUP" ? "LOOKUP" : "FULL")}
              >
                <option value="FULL">Ra lệnh được như nhân viên (cả tạo ảnh)</option>
                <option value="LOOKUP">Chỉ tra cứu, tính giá, lưu mẫu ưng</option>
                <option value="NONE">Không nhận lệnh</option>
              </NativeSelect>
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="groupGuestDailyImages">Lượt tạo ảnh mỗi ngày</Label>
              <Input
                id="groupGuestDailyImages"
                type="number"
                min={0}
                max={GUEST_DAILY_IMAGES_MAX}
                value={v.groupGuestDailyImages}
                onChange={numberChange(set, "groupGuestDailyImages")}
                disabled={v.groupGuestAccess !== "FULL"}
                className="h-10"
              />
            </div>
          </div>
          <p className="text-xs text-muted-foreground">Lượt tạo ảnh tính riêng từng nhóm, mặc định {DEFAULT_GUEST_DAILY_IMAGES}. Đặt 0 để người chưa ghép nối không tạo được ảnh.</p>
          <SaveButton onClick={() => save(["groupGuestAccess", "groupGuestDailyImages"])} saving={saving}>
            Lưu quyền ra lệnh
          </SaveButton>
          <More>
            <p>Lệnh của người chưa ghép nối chạy dưới tài khoản của người phụ trách nhóm (sale phụ trách thư mục khách; nhóm nội bộ thì là quản trị viên), và ảnh họ tạo vẫn tính vào hạn mức ngày của người đó.</p>
            <p>Cả nhóm dùng chung một mạch việc: người sau nói tiếp được việc của người trước, lệnh được xử lý lần lượt. Hết lượt thì trợ lý báo trong nhóm và chỉ còn nhận việc tạo ảnh từ nhân viên đã ghép nối cho tới hôm sau.</p>
            <p>Nhóm có khách vẫn giấu thông tin nội bộ và chỉ làm việc trong thư mục khách của nhóm. Nhóm nội bộ thì ai cũng xem được thông tin nội bộ, nên chỉ bật &quot;Nhóm nội bộ&quot; cho nhóm toàn người của xưởng.</p>
          </More>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Hộp thư Zalo trên web</CardTitle>
          <CardDescription>Nhân viên xem tin khách nhắn bot, trả lời và gửi ảnh mẫu ngay trên web.</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <SwitchRow checked={v.inbox} onChange={(c) => toggle("inbox", c)} disabled={off} title="Bật Hộp thư Zalo" desc="Tắt thì mục Hộp thư ẩn khỏi menu và tin khách nhắn bot không còn được lưu." />
          <SwitchRow checked={v.aiDraft} onChange={(c) => toggle("aiDraft", c)} disabled={off || !v.inbox} title="Nút “AI soạn” cho nhân viên" desc="AI soạn sẵn câu trả lời để nhân viên sửa rồi gửi, không tự gửi." />
        </CardContent>
      </Card>
    </div>
  );
}
