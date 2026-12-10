/**
 * Chữ ở đầu ảnh thành phẩm: tên khách hàng và tên thương hiệu (docs/DECISIONS.md D156). Phép tính thuần, có test.
 *
 * Ảnh gửi cho khách và có thể bị chuyển tiếp, nên số điện thoại lỡ gõ chung vào ô tên ("Anh Minh 0912 345 678",
 * "Chị Lan - SĐT: 0987.654.321") phải được bỏ đi trước khi in lên ảnh.
 */

/** Một số điện thoại viết liền hoặc ngắt bằng dấu cách, chấm, gạch: từ 8 chữ số trở lên, có thể mở đầu bằng +84. */
const PHONE = String.raw`\+?\d(?:[\s.\-]?\d){7,}`;
/** Chữ dẫn đứng ngay trước số ("SĐT:", "ĐT", "Zalo", "Hotline", "Tel"), bỏ cùng với số. */
const PHONE_LABEL = String.raw`(?<![\p{L}\p{N}])(?:s[đd]t|[đd]t|tel|phone|mobile|hotline|zalo|(?:số\s+)?điện\s+thoại)\s*[:.\-]?\s*`;

/** Bỏ mọi số điện thoại (và chữ dẫn của nó) khỏi một cái tên, dọn dấu ngoặc và dấu nối thừa. Tên chỉ có số điện thoại thì trả chuỗi rỗng. */
export function stripPhone(name: string | null | undefined): string {
  return (name ?? "")
    .replace(new RegExp(`(?:${PHONE_LABEL})?${PHONE}`, "giu"), " ")
    .replace(/\(\s*\)|\[\s*\]/g, " ")
    .replace(/\s+/g, " ")
    .replace(/^[\s\-–—|,;:/.]+|[\s\-–—|,;:/(]+$/g, "")
    .replace(/\s+([,;:)])/g, "$1")
    .trim();
}

const same = (a: string, b: string) => a.localeCompare(b, "vi", { sensitivity: "base" }) === 0;

/**
 * Hai phần chữ ở đầu ảnh: tên khách hàng rồi tên thương hiệu, đều đã bỏ số điện thoại. Khách và thương hiệu trùng tên (khách
 * là chính công ty đó) thì chỉ còn tên thương hiệu; thiếu một trong hai thì in phần còn lại.
 */
export function ownerParts(input: { customer?: string | null; brand?: string | null }): { customer: string; brand: string } {
  const customer = stripPhone(input.customer);
  const brand = stripPhone(input.brand);
  if (!brand) return { customer: "", brand: customer };
  return { customer: customer && !same(customer, brand) ? customer : "", brand };
}
