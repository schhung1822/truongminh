/**
 * Phép toán hình thái trên mặt nạ nhị phân (Uint8Array, 1 = nội dung), thuần, không phụ thuộc DOM.
 * Dùng biến đổi khoảng cách Euclid (Felzenszwalb & Huttenlocher) để nới (dilate) và co (erode) đúng hình tròn.
 */

/** Biến đổi khoảng cách một chiều (bình phương). `f` là hàm đầu vào, kết quả ghi vào `d`. */
function edt1(f: Float64Array, n: number, d: Float64Array, v: Int32Array, z: Float64Array): void {
  let k = 0;
  v[0] = 0;
  z[0] = -1e30;
  z[1] = 1e30;
  for (let q = 1; q < n; q++) {
    let s = (f[q] + q * q - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
    while (s <= z[k]) {
      k--;
      s = (f[q] + q * q - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
    }
    k++;
    v[k] = q;
    z[k] = s;
    z[k + 1] = 1e30;
  }
  k = 0;
  for (let q = 0; q < n; q++) {
    while (z[k + 1] < q) k++;
    const dq = q - v[k];
    d[q] = dq * dq + f[v[k]];
  }
}

/** Bình phương khoảng cách từ mỗi điểm tới điểm nội dung (khác 0) gần nhất. Không có điểm nào thì ra số rất lớn (1e20). */
export function edt(src: Uint8Array, w: number, h: number): Float32Array {
  const INF = 1e20;
  const n = Math.max(w, h);
  const f = new Float64Array(n);
  const d = new Float64Array(n);
  const v = new Int32Array(n);
  const z = new Float64Array(n + 1);
  const out = new Float32Array(w * h);
  for (let x = 0; x < w; x++) {
    for (let y = 0; y < h; y++) f[y] = src[y * w + x] ? 0 : INF;
    edt1(f, h, d, v, z);
    for (let y = 0; y < h; y++) out[y * w + x] = d[y];
  }
  for (let y = 0; y < h; y++) {
    const o = y * w;
    for (let x = 0; x < w; x++) f[x] = out[o + x];
    edt1(f, w, d, v, z);
    for (let x = 0; x < w; x++) out[o + x] = d[x];
  }
  return out;
}

/** Nới mặt nạ ra `r` điểm ảnh (hình tròn). */
export function dilate(m: Uint8Array, w: number, h: number, r: number): Uint8Array {
  const d = edt(m, w, h);
  const o = new Uint8Array(w * h);
  const r2 = r * r;
  for (let i = 0; i < o.length; i++) o[i] = d[i] <= r2 ? 1 : 0;
  return o;
}

/** Co mặt nạ vào `r` điểm ảnh (hình tròn). */
export function erode(m: Uint8Array, w: number, h: number, r: number): Uint8Array {
  const inv = new Uint8Array(w * h);
  for (let i = 0; i < inv.length; i++) inv[i] = m[i] ? 0 : 1;
  const d = edt(inv, w, h);
  const o = new Uint8Array(w * h);
  const r2 = r * r;
  for (let i = 0; i < o.length; i++) o[i] = d[i] > r2 ? 1 : 0;
  return o;
}

/** Đóng (nới rồi co): lấp khe hẹp và nối các phần cách nhau dưới 2r. */
export function close(m: Uint8Array, w: number, h: number, r: number): Uint8Array {
  return erode(dilate(m, w, h, r), w, h, r);
}

/** Bỏ các đốm nội dung (liên thông 8 hướng) nhỏ hơn `minPx` điểm ảnh. Sửa trực tiếp trên `m`. */
export function removeSmall(m: Uint8Array, w: number, h: number, minPx: number): void {
  const lab = new Int32Array(w * h);
  const st = new Int32Array(w * h);
  let id = 0;
  for (let i = 0; i < m.length; i++) {
    if (!m[i] || lab[i]) continue;
    id++;
    let sp = 0;
    const members: number[] = [];
    st[sp++] = i;
    lab[i] = id;
    while (sp) {
      const p = st[--sp];
      members.push(p);
      const x = p % w;
      const y = (p - x) / w;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const X = x + dx;
          const Y = y + dy;
          if (X < 0 || Y < 0 || X >= w || Y >= h) continue;
          const q = Y * w + X;
          if (m[q] && !lab[q]) {
            lab[q] = id;
            st[sp++] = q;
          }
        }
      }
    }
    if (members.length < minPx) for (const p of members) m[p] = 0;
  }
}

/** Lấp mọi lỗ bên trong (vùng nền không nối được ra mép ảnh theo 4 hướng). */
export function fillHoles(m: Uint8Array, w: number, h: number): Uint8Array {
  const out = new Uint8Array(w * h); // 1 = nền đã nối với mép
  const st = new Int32Array(w * h);
  let sp = 0;
  const push = (i: number) => {
    if (!m[i] && !out[i]) {
      out[i] = 1;
      st[sp++] = i;
    }
  };
  for (let x = 0; x < w; x++) {
    push(x);
    push((h - 1) * w + x);
  }
  for (let y = 0; y < h; y++) {
    push(y * w);
    push(y * w + w - 1);
  }
  while (sp) {
    const p = st[--sp];
    const x = p % w;
    const y = (p - x) / w;
    if (x > 0) push(p - 1);
    if (x < w - 1) push(p + 1);
    if (y > 0) push(p - w);
    if (y < h - 1) push(p + w);
  }
  for (let i = 0; i < out.length; i++) out[i] = out[i] ? 0 : 1;
  return out;
}
