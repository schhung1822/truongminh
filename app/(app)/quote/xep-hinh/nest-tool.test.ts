// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { WebJob, WebReply } from "@/lib/nesting/cut/web-job";
import { NestTool } from "./nest-tool";

/**
 * Trang Xếp hình decal chạy trong jsdom với bộ xếp THẬT (qua runWebJob) nhưng thay Web Worker bằng bản giả chạy ngay trong tiến trình:
 * kiểm luồng React (tự xếp lại khi đổi thông số, nhớ đường cắt, tối ưu thêm cả lô hoặc riêng một tấm) mà không cần trình duyệt.
 */

const h = vi.hoisted(() => ({ calls: [] as WebJob[] }));

vi.mock("./nest-worker", async () => {
  const { runWebJob } = await import("@/lib/nesting/cut/web-job");
  return {
    startNestWorker: (job: WebJob, onReply: (m: WebReply) => void) => {
      h.calls.push(job);
      let alive = true;
      void (async () => {
        await new Promise((r) => setTimeout(r, 0));
        const replies: WebReply[] = [];
        runWebJob({ ...job, budgetMs: Math.min(job.budgetMs, 300) }, (m) => replies.push(m));
        for (const m of replies) {
          if (!alive) return;
          onReply(m);
          await new Promise((r) => setTimeout(r, 0));
        }
      })();
      return {
        stop: () => {
          alive = false;
        },
      };
    },
  };
});

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Ảnh w x h: hình tròn đặc ở giữa, nền trong suốt. */
function disc(w: number, hh: number): Uint8ClampedArray {
  const d = new Uint8ClampedArray(w * hh * 4);
  for (let y = 0; y < hh; y++) {
    for (let x = 0; x < w; x++) {
      const o = (y * w + x) * 4;
      d[o] = 200;
      d[o + 3] = (x - w / 2) ** 2 + (y - hh / 2) ** 2 <= (Math.min(w, hh) / 2 - 2) ** 2 ? 255 : 0;
    }
  }
  return d;
}

let root: Root | null = null;
let box: HTMLElement | null = null;

beforeAll(() => {
  const g = globalThis as unknown as Record<string, unknown>;
  g.createImageBitmap = async () => ({ width: 200, height: 200, close() {} });
  URL.createObjectURL = () => "blob:giả";
  URL.revokeObjectURL = () => {};
  HTMLCanvasElement.prototype.getContext = function () {
    return { drawImage() {}, getImageData: (_x: number, _y: number, w: number, hh: number) => ({ data: disc(w, hh) }) } as unknown as CanvasRenderingContext2D;
  } as unknown as HTMLCanvasElement["getContext"];
});

afterEach(async () => {
  await act(async () => root?.unmount());
  box?.remove();
  root = null;
  box = null;
  h.calls.length = 0;
});

const text = () => box!.textContent ?? "";

async function waitFor(cond: () => boolean, ms = 20000) {
  const t0 = Date.now();
  while (!cond()) {
    if (Date.now() - t0 > ms) throw new Error(`Hết giờ chờ. Nội dung trang: ${text().slice(0, 400)}`);
    await act(async () => {
      await sleep(40);
    });
  }
}

/** Gõ vào ô nhập do React quản lý. */
async function typeInto(el: HTMLInputElement, value: string) {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

const byLabel = (label: string) => box!.querySelector(`[aria-label="${label}"]`) as HTMLInputElement;
const button = (re: RegExp) => [...box!.querySelectorAll("button")].find((b) => re.test(b.textContent ?? "")) as HTMLButtonElement | undefined;
const tabs = () => [...box!.querySelectorAll('[role="tab"]')].map((t) => t.textContent ?? "");
const idle = () => !/Đang (xếp hình|tối ưu)/.test(text());

async function mount() {
  box = document.createElement("div");
  document.body.appendChild(box);
  root = createRoot(box);
  await act(async () => root!.render(createElement(NestTool)));
}

async function upload(name = "logo.png") {
  const input = box!.querySelector('input[type="file"]') as HTMLInputElement;
  Object.defineProperty(input, "files", { value: [new File(["x"], name, { type: "image/png" })], configurable: true });
  await act(async () => {
    input.dispatchEvent(new Event("change", { bubbles: true }));
    await sleep(20);
  });
  await waitFor(() => !!byLabel(`Chiều rộng thật của ${name} (mm)`));
}

describe("Trang Xếp hình decal", () => {
  it("tự xếp ngay khi tải logo, đổi số lượng thì xếp lại bằng đường cắt đã nhớ, tắt tự xếp thì đứng yên", async () => {
    await mount();
    expect(text()).toContain("Chưa có kết quả");
    await upload();
    await typeInto(byLabel("Chiều rộng thật của logo.png (mm)"), "40");
    await typeInto(byLabel("Số lượng của logo.png"), "30");

    await waitFor(() => h.calls.length >= 1 && idle() && /Hình đã xếp/.test(text()));
    expect(h.calls).toHaveLength(1); // gõ liền hai ô chỉ xếp một lần (chờ người dùng gõ xong)
    expect("rgba" in h.calls[0].logos[0]).toBe(true);
    expect(h.calls[0].seed).toBeTypeOf("number");
    expect(text()).toContain("Số tấm cần dùng");

    // đổi số lượng: xếp lại, dùng lại đường cắt đã dựng (không giải mã ảnh lại)
    await typeInto(byLabel("Số lượng của logo.png"), "120");
    await waitFor(() => h.calls.length >= 2 && idle() && tabs().length >= 2);
    expect("cutline" in h.calls[1].logos[0]).toBe(true);
    expect(h.calls[1].seed).not.toBe(h.calls[0].seed); // mỗi lần một hạt giống khác

    // tắt tự xếp lại: đổi số lượng nhưng không có lần chạy mới
    const auto = [...box!.querySelectorAll("label")].find((l) => /Tự xếp lại/.test(l.textContent ?? ""))!.querySelector("input") as HTMLInputElement;
    await act(async () => auto.click());
    const before = h.calls.length;
    await typeInto(byLabel("Số lượng của logo.png"), "121");
    await act(async () => {
      await sleep(900);
    });
    expect(h.calls).toHaveLength(before);
  }, 60000);

  it("tối ưu thêm cả lô và riêng một tấm: giữ đủ số hình, các tấm khác không đổi", async () => {
    await mount();
    await upload();
    await typeInto(byLabel("Chiều rộng thật của logo.png (mm)"), "40");
    await typeInto(byLabel("Số lượng của logo.png"), "120");
    await waitFor(() => h.calls.length >= 1 && idle() && tabs().length >= 2);

    const counts = () => tabs().map((t) => Number(/(\d+) hình/.exec(t)![1]));
    const total = (c: number[]) => c.reduce((a, b) => a + b, 0);
    const first = counts();
    expect(total(first)).toBe(120);
    const callsBefore = h.calls.length;

    // riêng tấm 1 (đang xem tấm 1)
    const radio = [...box!.querySelectorAll('input[type="radio"]')].find((r) => /Chỉ riêng tấm 1/.test(r.closest("label")?.textContent ?? "")) as HTMLInputElement;
    await act(async () => radio.click());
    await act(async () => button(/Tối ưu riêng tấm 1/)!.click());
    await waitFor(() => h.calls.length > callsBefore && idle());
    const sheetCall = h.calls[callsBefore];
    expect(sheetCall.engineOnly).toBe(true);
    expect(sheetCall.logos).toHaveLength(1);
    expect(sheetCall.logos[0].qty).toBe(first[0]); // chỉ các hình đang nằm trên tấm 1
    expect("cutline" in sheetCall.logos[0]).toBe(true);
    expect(sheetCall.order ?? null).toBeNull();
    const afterSheet = counts();
    expect(afterSheet).toEqual(first); // số hình mỗi tấm không đổi, chỉ cách xếp trên tấm 1 có thể gọn hơn

    // tất cả các tấm: bắt đầu từ thứ tự tốt nhất đang có
    const radioAll = [...box!.querySelectorAll('input[type="radio"]')].find((r) => /Tất cả các tấm/.test(r.closest("label")?.textContent ?? "")) as HTMLInputElement;
    await act(async () => radioAll.click());
    const callsMid = h.calls.length;
    await act(async () => button(/Tối ưu thêm tất cả các tấm/)!.click());
    await waitFor(() => h.calls.length > callsMid && idle());
    const allCall = h.calls[callsMid];
    expect(allCall.engineOnly).toBe(true);
    expect(allCall.logos[0].qty).toBe(120);
    expect(allCall.order).toHaveLength(120);
    const afterAll = counts();
    expect(total(afterAll)).toBe(120); // không mất hình nào
    expect(afterAll.length).toBeLessThanOrEqual(first.length); // chỉ được ít tấm hơn hoặc bằng
    expect(text()).not.toContain("không qua kiểm tra lại");
  }, 90000);
});
