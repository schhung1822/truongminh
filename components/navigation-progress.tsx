"use client";

import { useEffect, useOptimistic, useState } from "react";
import { NAVIGATION_START_EVENT } from "@/lib/navigation-events";

/** Trang tải lại cả trang mà sau ngần này vẫn chưa bị thay thì thôi báo "đang tải", để thanh không bao giờ kẹt lại. */
const DOCUMENT_LOAD_TIMEOUT_MS = 10_000;

/**
 * Thanh mảnh ở mép trên màn hình, chạy trong lúc chờ trang mới: bấm một cái là thấy ngay ứng dụng đã nhận, kể cả khi máy
 * chủ trả lời chậm. Kiểu dáng (thanh chạy, làm mờ nội dung trang cũ) nằm ở app/globals.css, mục ".nav-progress".
 *
 * Hai nguồn báo "đang chuyển trang":
 *  1. Chuyển trang trong ứng dụng (link, router.push, <Form>, lùi/tiến): instrumentation-client.ts phát sự kiện ngay bên
 *     trong lượt chuyển tiếp (transition) của React mà Next mở cho lần chuyển trang đó. Giá trị đặt bằng useOptimistic
 *     trong một lượt như vậy tự quay về false đúng lúc lượt ấy kết thúc, tức là lúc trang mới (hoặc khung chờ loading.tsx
 *     của nó) hiện ra. Nhờ vậy không phải tự dò khi nào chuyển trang xong, và cũng không kẹt khi bấm vào chính trang đang
 *     mở. Đây cũng là cách useLinkStatus của Next hoạt động.
 *  2. Form lọc/tìm kiếm kiểu <form method="get"> thường: trình duyệt tải lại cả trang, React không biết gì, nên ta nghe
 *     sự kiện submit. Trang mới về thì thanh mất theo trang cũ.
 */
export function NavigationProgress() {
  const [routerPending, setRouterPending] = useOptimistic(false);
  const [documentPending, setDocumentPending] = useState(false);

  useEffect(() => {
    const onRouterStart = () => setRouterPending(true);

    let timer: ReturnType<typeof setTimeout> | undefined;
    const onSubmit = (event: SubmitEvent) => {
      // Đã có nơi tự xử lý (Server Action của React, <Form> của Next): trang không tải lại, mục 1 lo phần báo.
      if (event.defaultPrevented) return;
      const form = event.target;
      if (!(form instanceof HTMLFormElement) || form.method !== "get") return;
      if (form.target && form.target !== "_self") return; // mở ở thẻ khác: trang này đứng yên
      const action = new URL(form.action, window.location.href);
      if (action.origin !== window.location.origin || action.pathname.startsWith("/api/")) return; // tải file, sang trang ngoài
      setDocumentPending(true);
      clearTimeout(timer);
      timer = setTimeout(() => setDocumentPending(false), DOCUMENT_LOAD_TIMEOUT_MS);
    };
    // Bấm nút lùi của trình duyệt quay về đúng trang này (lấy từ bộ nhớ đệm, còn nguyên trạng thái cũ): tắt thanh.
    const onPageShow = (event: PageTransitionEvent) => {
      if (event.persisted) setDocumentPending(false);
    };

    // Nghe trên window (không phải document) để chạy SAU các hàm xử lý của React, lúc đó mới biết submit đã bị chặn chưa.
    window.addEventListener(NAVIGATION_START_EVENT, onRouterStart);
    window.addEventListener("submit", onSubmit);
    window.addEventListener("pageshow", onPageShow);
    return () => {
      window.removeEventListener(NAVIGATION_START_EVENT, onRouterStart);
      window.removeEventListener("submit", onSubmit);
      window.removeEventListener("pageshow", onPageShow);
      clearTimeout(timer);
    };
  }, [setRouterPending]);

  return (
    <div className="nav-progress" data-state={routerPending || documentPending ? "loading" : "idle"} aria-hidden="true">
      <div />
    </div>
  );
}
