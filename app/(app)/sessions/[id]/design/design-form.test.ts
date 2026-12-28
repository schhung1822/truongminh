// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ create: vi.fn<(input: Record<string, unknown>) => Promise<{ sessionId: string }>>(async () => ({ sessionId: "s1" })) }));
vi.mock("../../actions", () => ({ createDesignSessionAction: m.create }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("./image-picker", () => ({ ImagePicker: () => null }));
vi.mock("./pinterest-picker", () => ({ PinterestStylePicker: () => null }));

import { DesignForm } from "./design-form";

let root: Root;
let box: HTMLDivElement;
beforeEach(async () => {
  vi.clearAllMocks();
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  box = document.body.appendChild(document.createElement("div"));
  root = createRoot(box);
  await act(async () =>
    root.render(
      createElement(DesignForm, { parentSessionId: "p1", logoId: "l1", images: [], initialSelected: ["m1"], styleNames: ["Tối giản"], resolution: "1K", aspectRatio: "1:1", imageModel: "x", quota: null, showCost: false, isAdmin: false }),
    ),
  );
});
afterEach(async () => {
  await act(async () => root.unmount());
  box.remove();
});

const click = (label: string) => act(async () => [...box.querySelectorAll("button")].find((b) => b.textContent?.includes(label))!.click());
const way = () => box.querySelector<HTMLSelectElement>("#stylize-way");
const pick = (value: string) =>
  act(async () => {
    way()!.value = value;
    way()!.dispatchEvent(new Event("change", { bubbles: true }));
  });

it("mặc định giữ logo, mỗi mẫu thêm một ý (D222, D223)", async () => {
  expect(way()!.value).toBe("free");
  expect(box.textContent).toContain("Logo gốc giữ nguyên, phần lớn không có khuôn");
  await click("Bắt đầu cách điệu");
  expect(m.create.mock.calls[0][0]).toMatchObject({ mode: "stylize", way: "free", materialIds: ["m1"] });
});

it("chọn chỉ đổi cắt xẻ bên trong (D219): trang nói rõ và gửi đúng lựa chọn", async () => {
  await pick("inside");
  expect(box.textContent).toContain("không thêm tấm nền");
  await click("Bắt đầu cách điệu");
  expect(m.create.mock.calls[0][0]).toMatchObject({ mode: "stylize", way: "inside" });
});

it("chuyển sang đặt lên sản phẩm thì ô này ẩn đi", async () => {
  await pick("inside");
  await click("Đặt lên sản phẩm");
  expect(way()).toBeNull();
});

it("chọn đặt logo trên tấm nền (D222)", async () => {
  await pick("plate");
  await click("Bắt đầu cách điệu");
  expect(m.create.mock.calls[0][0]).toMatchObject({ mode: "stylize", way: "plate" });
});
