"use client";

import Link from "next/link";
import { useTransition } from "react";
import { Loader2Icon, SparklesIcon } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { DEFAULT_GUEST_DAILY_IMAGES, GUEST_DAILY_IMAGES_MAX } from "@/lib/zalo/personal/commander";
import type { ZaloSettings } from "@/lib/zalo/settings";
import { testChatAction } from "./feature-actions";
import { MasterOffNotice, numberChange, SaveButton, SwitchRow, useZaloSettings } from "./settings-kit";

/** Một mục của bản khai năng lực tạo ảnh (lib/zalo/agent/mcp/manifest.ts), rút gọn để hiện cho quản trị viên đọc. */
export type AbilityRow = { name: string; title: string; group: "tao_anh" | "sau_tao_anh" | "dieu_khien"; cost: string };

const ABILITY_GROUPS: { key: AbilityRow["group"]; label: string }[] = [
  { key: "tao_anh", label: "Tạo ảnh mới (tốn lượt)" },
  { key: "sau_tao_anh", label: "Việc đi sau một lượt ảnh (không tốn lượt)" },
  { key: "dieu_khien", label: "Khi chưa làm được ngay" },
];

export function BotSettings({ initial, tokenSet, analysis }: { initial: ZaloSettings; tokenSet: boolean; analysis: { keyReady: boolean; abilities: AbilityRow[] } }) {
  const { v, set, toggle, save, saving, off } = useZaloSettings(initial);
  const [testing, startTesting] = useTransition();

  function testAi(model: string) {
    startTesting(async () => {
      const r = await testChatAction(model);
      if (r.error) toast.error(r.error);
      else toast.success(r.ok ?? "AI trả lời được.");
    });
  }

  return (
    <div className="flex flex-col gap-6">
      <MasterOffNotice enabled={v.enabled} tokenSet={tokenSet} />

      <Card>
        <CardHeader>
          <CardTitle>Bot chỉ làm việc cho nhân viên</CardTitle>
          <CardDescription>
            Bot không tự nói chuyện với khách: không tự trả lời, không chào, không trả lời nhanh. Nhân viên là người nói với khách. Bot chỉ chạy khi nhân viên đã ghép nối tag bot (hoặc nhắn riêng cho bot) để nhờ làm ảnh,
            giải thích kỹ thuật, hoặc khi nhân viên bấm “AI soạn” trong Hộp thư. Kiến thức bot dùng nằm ở{" "}
            <Link href="/admin/business" className="underline underline-offset-4">
              Thông tin doanh nghiệp
            </Link>
            , mỗi AI chỉ nhận phần dành cho nó.
          </CardDescription>
        </CardHeader>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Trợ lý nhận lệnh (tag bot trong nhóm)</CardTitle>
          <CardDescription>
            Nhân viên đã ghép nối và gắn tài khoản web tag bot trong nhóm khách (hoặc nhắn riêng cho bot) rồi nói việc cần làm bằng lời thường. Bot tự tra khách, xem lịch sử, tạo ảnh, tính giá và hỏi lại khi thiếu
            thông tin: &quot;tạo ảnh cho khách Minh theo mẫu khách từng ưng&quot;, làm catalog cho logo vừa gửi (AI chọn chất liệu hợp logo), chọn ô trên catalog để thiết kế, gửi lại mẫu cũ, hỏi tiến độ, hỏi kỹ thuật.
            Việc từ 4 ảnh trở xuống bot làm luôn. Nhiều hơn mà do bot tự suy ra, hoặc từ 12 lượt trở lên, thì bot hỏi xác nhận trước khi làm. Ảnh tạo xong bot gửi lại đúng cuộc chat đó. Với bot Zalo, khách trong nhóm không ra lệnh được; với tài khoản Zalo cá nhân, ai trong nhóm đã bật trợ lý cũng ra lệnh được (thẻ ngay bên dưới). Mỗi tin tốn 1-3 lượt hỏi AI
            (mỗi lượt khoảng 5-10 giây); ảnh tạo thuộc hạn mức của nhân viên. Xem ví dụ ở Hướng dẫn sử dụng.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <SwitchRow checked={v.agent} onChange={(c) => toggle("agent", c)} disabled={off} title="Bật trợ lý nhận lệnh" desc="Công tắc chung cho cả bot Zalo và tài khoản Zalo cá nhân: tắt thì không ai ra lệnh được ở đâu cả. Bot cần webhook và nhân viên đã ghép nối (Nhân viên và quyền); tài khoản Zalo cá nhân cần đã chọn vai trò trợ lý và bật trợ lý ở từng nhóm. Trong nhóm phải @tag thì mới được coi là lệnh." />
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="agentTagName">Tên gọi chung cho mọi bot (không bắt buộc)</Label>
            <Input id="agentTagName" value={v.agentTagName} onChange={(e) => set("agentTagName", e.target.value)} maxLength={200} className="h-10 sm:max-w-md" placeholder="Ví dụ: Trợ lý xưởng" />
            <p className="text-xs text-muted-foreground">
              Mỗi bot đã có ô &quot;Tên bot trên Zalo&quot; riêng ở trang của bot (Kết nối &gt; Zalo &gt; bấm vào bot): điền ở đó là đủ. Ô này chỉ dùng khi muốn MỌI bot cùng nhận thêm một tên
              gọi nữa; nhiều tên thì cách nhau bằng dấu phẩy. Bot nào chưa có tên nào thì coi mọi tin nhân viên gửi mà nó nhận được là lệnh.
            </p>
          </div>
          <SaveButton onClick={() => save(["agentTagName"])} saving={saving}>
            Lưu tên gọi chung
          </SaveButton>
        </CardContent>
      </Card>

      <Card id="ai-ra-lenh" className="scroll-mt-6">
        <CardHeader>
          <CardTitle>Ai được ra lệnh trong nhóm của Zalo cá nhân</CardTitle>
          <CardDescription>
            Trong nhóm đã bật trợ lý, nhân viên đã ghép nối tag tài khoản Zalo để ra lệnh dưới tài khoản và hạn mức của chính họ. Ở đây chọn người CHƯA ghép nối (khách, quản lý, đồng nghiệp) tag
            tài khoản thì được làm tới đâu. Lệnh của họ chạy dưới tài khoản của người phụ trách nhóm (sale phụ trách thư mục khách; nhóm nội bộ thì là quản trị viên). Cả nhóm dùng chung một mạch
            việc: người sau nói tiếp được việc của người trước, lệnh được xử lý lần lượt từng cái.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-5">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="groupGuestAccess">Người chưa ghép nối tag tài khoản thì</Label>
            <NativeSelect
              id="groupGuestAccess"
              value={v.groupGuestAccess}
              onChange={(e) => set("groupGuestAccess", e.target.value === "NONE" ? "NONE" : e.target.value === "LOOKUP" ? "LOOKUP" : "FULL")}
              className="h-10 sm:max-w-md"
            >
              <option value="FULL">Ra lệnh được như nhân viên (cả tạo ảnh)</option>
              <option value="LOOKUP">Chỉ tra cứu, tính giá, lưu mẫu ưng (không tạo ảnh)</option>
              <option value="NONE">Không nhận lệnh (chỉ nhân viên đã ghép nối)</option>
            </NativeSelect>
            <p className="text-xs text-muted-foreground">
              Nhóm có khách vẫn giấu thông tin nội bộ và chỉ làm việc trong thư mục khách của nhóm, ai ra lệnh cũng vậy. Nhóm nội bộ thì người chưa ghép nối cũng xem được thông tin nội bộ, nên chỉ
              bật &quot;Nhóm nội bộ&quot; cho nhóm toàn người của xưởng.
            </p>
          </div>

          <div className="flex flex-col gap-1.5 sm:max-w-md">
            <Label htmlFor="groupGuestDailyImages">Lượt tạo ảnh mỗi ngày cho người chưa ghép nối, tính riêng từng nhóm</Label>
            <Input
              id="groupGuestDailyImages"
              type="number"
              min={0}
              max={GUEST_DAILY_IMAGES_MAX}
              value={v.groupGuestDailyImages}
              onChange={numberChange(set, "groupGuestDailyImages")}
              disabled={v.groupGuestAccess !== "FULL"}
              className="h-10 sm:max-w-xs"
            />
            <p className="text-xs text-muted-foreground">
              Mặc định {DEFAULT_GUEST_DAILY_IMAGES}. Hết lượt thì trợ lý báo trong nhóm và chỉ còn nhận việc tạo ảnh từ nhân viên đã ghép nối cho tới hôm sau. Đặt 0 để người chưa ghép nối không tạo
              được ảnh nào. Ảnh họ tạo vẫn tính vào hạn mức ngày của người phụ trách nhóm (quản trị viên thì không giới hạn).
            </p>
          </div>

          <SaveButton onClick={() => save(["groupGuestAccess", "groupGuestDailyImages"])} saving={saving}>
            Lưu quyền ra lệnh trong nhóm
          </SaveButton>
        </CardContent>
      </Card>

      <Card id="phan-tich" className="scroll-mt-6">
        <CardHeader>
          <CardTitle>Phân tích yêu cầu tạo ảnh bằng Claude (nhóm của Zalo cá nhân)</CardTitle>
          <CardDescription>
            Trong nhóm của tài khoản Zalo cá nhân, trước khi làm một lệnh, một model của Claude đọc hội thoại của nhóm, mạch việc đang làm và NHÌN các ảnh người ra lệnh đã gửi, rồi đối chiếu với bản khai năng lực bên dưới (soạn theo
            khuôn MCP) để chọn đúng việc và điền đúng tham số. Chưa đủ để làm đúng thì trợ lý hỏi lại một câu; việc hệ thống không có thì trợ lý nói thật; AI tự thấy chưa chắc thì trợ lý hỏi xác nhận trước khi tốn lượt. Lệnh
            được chọn vẫn qua đủ các chốt cũ: quyền của người ra lệnh, hạn mức, thư mục khách của nhóm. Lệnh gõ theo mẫu, tin chỉ trả lời &quot;ok&quot; và tin hỏi giá không qua bước này. Bước này hỏng thì trợ lý tự làm theo cách
            cũ và ghi một dòng ở Hoạt động.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          {!analysis.keyReady && (
            <p className="rounded-lg border border-dashed border-amber-400 bg-amber-50 p-3 text-sm text-amber-900">
              Hệ thống chưa có khóa Anthropic (hoặc đang chạy chế độ AI giả) nên bước này chưa chạy, trợ lý đang làm theo cách cũ. Nhập khóa ở{" "}
              <Link href="/admin/connections/anthropic" className="font-medium underline underline-offset-4">
                Hệ thống &gt; Kết nối &gt; Claude (Anthropic)
              </Link>
              , khóa có hiệu lực ngay; sau đó bấm Thử AI ở dưới để kiểm tra.
            </p>
          )}
          <SwitchRow
            checked={v.requestAnalysis}
            onChange={(c) => toggle("requestAnalysis", c)}
            disabled={off}
            title="Phân tích yêu cầu tạo ảnh trước khi làm"
            desc="Mỗi lệnh trong nhóm tốn thêm một lượt hỏi Claude có kèm ảnh (thường 5 đến 20 giây), tính tiền ở tài khoản Anthropic. Tắt thì trợ lý làm như trước: model chat ở thẻ Model AI tự chọn lệnh, không nhìn ảnh."
          />
          <div className="grid gap-4 sm:grid-cols-[1fr_auto]">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="analysisModel">Model phân tích</Label>
              <Input id="analysisModel" value={v.analysisModel} onChange={(e) => set("analysisModel", e.target.value)} maxLength={100} className="h-10" />
              <p className="text-xs text-muted-foreground">
                Phải là model của Claude (tên bắt đầu bằng &quot;claude-&quot;). Mặc định claude-opus-5-6 (hiểu ý và nhìn ảnh kỹ nhất trong các model thường dùng); claude-sonnet-5-6 rẻ hơn khoảng một nửa, claude-haiku-5-5 rẻ và nhanh
                nhất nhưng dễ hiểu nhầm hơn. Model này cần tài khoản Anthropic để chế độ lưu dữ liệu 30 ngày (mặc định của Anthropic).
              </p>
            </div>
            <div className="flex items-end">
              <Button type="button" variant="outline" className="h-10" onClick={() => testAi(v.analysisModel)} disabled={testing || !v.analysisModel.trim()}>
                {testing ? <Loader2Icon className="animate-spin" /> : <SparklesIcon />}
                Thử AI
              </Button>
            </div>
          </div>
          <SaveButton onClick={() => save(["analysisModel"])} saving={saving}>
            Lưu model phân tích
          </SaveButton>
          <details className="rounded-lg border p-3 text-sm">
            <summary className="cursor-pointer font-medium">Bản khai năng lực AI đối chiếu ({analysis.abilities.length} mục)</summary>
            <div className="mt-3 flex flex-col gap-4">
              {ABILITY_GROUPS.map((g) => (
                <div key={g.key} className="flex flex-col gap-1.5">
                  <p className="text-xs font-medium text-muted-foreground uppercase">{g.label}</p>
                  <ul className="flex flex-col gap-1.5">
                    {analysis.abilities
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
              <p className="text-xs text-muted-foreground">
                Việc nào không có trong danh sách này thì trợ lý không tạo được và sẽ nói thật. Mỗi mục còn ghi rõ khi nào dùng, khi nào không dùng, cần ảnh nào và ví dụ lời nói; nội dung đầy đủ nằm ở lib/zalo/agent/mcp/manifest.ts
                (thêm việc mới cho trợ lý thì khai thêm ở đó).
              </p>
            </div>
          </details>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Hộp thư Zalo trên web</CardTitle>
          <CardDescription>
            Nhân viên xem hội thoại khách nhắn bot, trả lời và gửi ảnh mẫu ngay trên web (menu Zalo &gt; Hộp thư Zalo). Tin của khách bị chặn không hiện ở hộp thư.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <SwitchRow checked={v.inbox} onChange={(c) => toggle("inbox", c)} disabled={off} title="Bật Hộp thư Zalo" desc="Tắt thì mục Hộp thư Zalo ẩn khỏi menu của mọi người và tin khách nhắn bot không còn được lưu. Công tắc này cũng có ở Hệ thống > Cấu hình." />
          <SwitchRow checked={v.aiDraft} onChange={(c) => toggle("aiDraft", c)} disabled={off || !v.inbox} title="Nút “AI soạn” cho nhân viên" desc="AI soạn sẵn câu trả lời (chỉ dùng kiến thức công khai) để nhân viên xem và sửa rồi mới gửi, không tự gửi. Tốn một ít token mỗi lần bấm." />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Model AI</CardTitle>
          <CardDescription>
            Model chat dùng cho trợ lý nhận lệnh, nút “AI soạn” và kịch bản chăm sóc nhóm. Tên bắt đầu bằng “claude-” gọi thẳng Anthropic (cần khóa nhập ở{" "}
            <Link href="/admin/connections/anthropic" className="underline underline-offset-4">
              Kết nối &gt; Claude (Anthropic)
            </Link>
            ), tên khác gọi qua kie.ai.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <div className="grid gap-4 sm:grid-cols-[1fr_auto]">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="chatModel">Model chat</Label>
              <Input id="chatModel" value={v.chatModel} onChange={(e) => set("chatModel", e.target.value)} maxLength={100} className="h-10" />
              <p className="text-xs text-muted-foreground">
                Gọi thẳng Anthropic, độc lập với kie.ai: claude-haiku-5-5 (rẻ, nhanh) hoặc claude-sonnet-5-5 (kỹ hơn, đắt hơn). Qua kie.ai đã thử chạy được: gpt-5-2; một số model (ví dụ gemini-2.5-flash) kie.ai báo &quot;channel is not supported&quot;,
                và kie.ai không nhận tên claude-... theo đường chat này. Bấm Thử AI để kiểm tra model trước khi dùng.
              </p>
            </div>
            <div className="flex items-end">
              <Button type="button" variant="outline" className="h-10" onClick={() => testAi(v.chatModel)} disabled={testing}>
                {testing ? <Loader2Icon className="animate-spin" /> : <SparklesIcon />}
                Thử AI
              </Button>
            </div>
          </div>
          <div className="grid gap-4 sm:grid-cols-[1fr_auto]">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="chatFallbackModel">Model dự phòng (không bắt buộc)</Label>
              <Input id="chatFallbackModel" value={v.chatFallbackModel} onChange={(e) => set("chatFallbackModel", e.target.value)} maxLength={100} className="h-10" placeholder="Để trống = không dùng" />
              <p className="text-xs text-muted-foreground">
                Khi model chính quá tải hoặc nhà cung cấp báo lỗi mà thử lại vẫn không được, bot thử model này thay vì báo lỗi ngay. Nên chọn nhà cung cấp KHÁC với model chính (ví dụ chính claude-haiku-5-5, dự phòng gpt-5-2) để một bên sập thì bên kia
                đỡ. Chỉ dùng được model đã bấm Thử AI báo chạy được, và nên là model biết trả lời đúng kiểu JSON như model chính, nếu không bot có thể trả lời lạc. Không đổi được lỗi hết token hay sai khóa: những lỗi đó model nào cũng gặp.
              </p>
            </div>
            <div className="flex items-end">
              <Button type="button" variant="outline" className="h-10" onClick={() => testAi(v.chatFallbackModel)} disabled={testing || !v.chatFallbackModel.trim()}>
                {testing ? <Loader2Icon className="animate-spin" /> : <SparklesIcon />}
                Thử dự phòng
              </Button>
            </div>
          </div>
          <div className="flex flex-col gap-1.5 sm:max-w-xs">
            <Label htmlFor="contextMessages">Số tin gần nhất AI đọc khi soạn nháp</Label>
            <Input id="contextMessages" type="number" min={1} max={40} value={v.contextMessages} onChange={numberChange(set, "contextMessages")} className="h-10" />
            <p className="text-xs text-muted-foreground">Nhiều hơn thì AI hiểu ngữ cảnh rõ hơn nhưng tốn token hơn.</p>
          </div>
          <SaveButton onClick={() => save(["chatModel", "chatFallbackModel", "contextMessages"])} saving={saving}>
            Lưu cài đặt model
          </SaveButton>
        </CardContent>
      </Card>
    </div>
  );
}
