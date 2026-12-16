import type { Ring } from "./types";

/**
 * File cắt cho máy laser (chuỗi thuần, chạy được ở trình duyệt lẫn máy chủ). Đơn vị mm, gốc toạ độ ở góc DƯỚI-TRÁI của tấm
 * (đổi từ hệ y hướng xuống của bộ xếp hình). Mỗi tấm một file; đường cắt là các đường khép kín.
 * Định dạng nào 3DLaser_S7 nhận tốt nhất phải thử trên máy thật (xem BAO_CAO_XEP_HINH_DECAL.md).
 */

const f3 = (n: number): string => String(Math.round(n * 1000) / 1000);

export type CutSheetFile = {
  widthMm: number;
  heightMm: number;
  rings: Ring[];
};

/**
 * DXF bản R12 (AC1009): POLYLINE khép kín, lớp CAT màu đỏ cho đường cắt. Bản R12 mở được ở hầu hết phần mềm (CorelDRAW, LaserCAD, ...).
 * `frame` thêm khung tấm ở lớp KHUNG màu xanh (phải tắt lớp này trước khi cắt).
 */
export function toDxf(s: CutSheetFile, o?: { frame?: boolean }): string {
  const H = s.heightMm;
  const out: string[] = [
    "0", "SECTION", "2", "HEADER", "9", "$ACADVER", "1", "AC1009", "9", "$INSUNITS", "70", "4", "0", "ENDSEC",
    "0", "SECTION", "2", "TABLES", "0", "TABLE", "2", "LAYER", "70", "2",
    "0", "LAYER", "2", "CAT", "70", "0", "62", "1", "6", "CONTINUOUS",
    "0", "LAYER", "2", "KHUNG", "70", "0", "62", "5", "6", "CONTINUOUS",
    "0", "ENDTAB", "0", "ENDSEC",
    "0", "SECTION", "2", "ENTITIES",
  ];
  const poly = (r: Ring, layer: string) => {
    out.push("0", "POLYLINE", "8", layer, "66", "1", "10", "0", "20", "0", "30", "0", "70", "1");
    for (const [x, y] of r) out.push("0", "VERTEX", "8", layer, "10", f3(x), "20", f3(H - y), "30", "0");
    out.push("0", "SEQEND", "8", layer);
  };
  for (const r of s.rings) poly(r, "CAT");
  if (o?.frame) {
    poly(
      [
        [0, 0],
        [s.widthMm, 0],
        [s.widthMm, s.heightMm],
        [0, s.heightMm],
      ],
      "KHUNG",
    );
  }
  out.push("0", "ENDSEC", "0", "EOF");
  return out.join("\r\n") + "\r\n";
}

/** HPGL/PLT: 40 đơn vị mỗi mm. */
export function toPlt(s: CutSheetFile): string {
  const u = (v: number) => Math.round(v * 40);
  let t = "IN;SP1;";
  for (const r of s.rings) {
    const pts = [...r, r[0]].map(([x, y]) => `${u(x)},${u(s.heightMm - y)}`);
    t += `PU${pts[0]};PD${pts.slice(1).join(",")};`;
  }
  return `${t}PU0,0;SP0;`;
}

/** SVG chỉ có đường cắt (nét đỏ), đơn vị mm. */
export function toSvg(s: CutSheetFile): string {
  const d = s.rings.map((r) => `M${r.map(([x, y]) => `${f3(x)} ${f3(y)}`).join("L")}Z`).join("");
  return `<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg" width="${s.widthMm}mm" height="${s.heightMm}mm" viewBox="0 0 ${s.widthMm} ${s.heightMm}"><path d="${d}" fill="none" stroke="#ff0000" stroke-width="0.1"/></svg>`;
}
