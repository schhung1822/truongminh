import { mulberry32 } from "./rng";
import type { RasterRot } from "./types";

/**
 * Bộ máy xếp hình theo lưới ô (cổng từ công cụ "Xếp hình decal" mẫu, bỏ phụ thuộc DOM, thêm hạt giống và giới hạn số lần thử).
 *  - Xếp tham lam theo ô: đặt từng hình ở chỗ thấp nhất, thử nhiều thứ tự và nhiều tập góc xoay, giữ phương án tốt nhất.
 *  - Với MỘT loại logo xếp nhiều bản: tìm thêm "mẫu lặp" (hai hình ghép khít rồi nhân ra theo hàng) để xếp kín hơn hẳn.
 * Chạy ĐỒNG BỘ và tốn CPU, nên nơi gọi phải chạy trong worker (worker_threads ở máy chủ, Web Worker ở trình duyệt).
 */

/** [tấm, logo, chỉ số xoay, ô x, ô y, bản thêm khi lấp đầy (1) hay đúng số lượng yêu cầu (0)] */
export type RawPlacement = [sheet: number, logo: number, rot: number, gx: number, gy: number, extra: 0 | 1];

export type NestJob = {
  /** kích thước tấm tính bằng ô */
  W: number;
  H: number;
  /** số ô bị chặn quanh mép tấm (lề) */
  mc: number;
  /** với mỗi logo, các lần xoay đã chuyển sang lưới ô */
  logos: RasterRot[][];
  qty: number[];
  /** true = lấp đầy tấm đầu tiên bằng bản sao đến khi hết chỗ (dùng cho báo giá: đếm số logo mỗi tấm) */
  fill: boolean;
  /** thời gian tối đa (ms) */
  budgetMs: number;
  /** số phương án thử tối đa; đủ số này thì dừng dù còn thời gian (để kết quả lặp lại được) */
  maxTries?: number;
  seed?: number;
  /** thứ tự của lần chạy trước, để tối ưu tiếp */
  order?: number[] | null;
  now?: () => number;
  onBest?: (r: NestProgress) => void;
  onLattice?: (densityPerCell2: number) => void;
  onTick?: (tries: number, elapsedMs: number) => void;
  shouldStop?: () => boolean;
};

export type NestProgress = {
  pl: RawPlacement[];
  /** số tấm đã dùng */
  n: number;
  /** số hình chưa xếp được */
  un: number;
  /** logo quá to so với tấm (không xoay kiểu nào lọt) */
  tb: boolean[];
  order: number[];
  tries: number;
  elapsedMs: number;
};

export type NestOutcome = NestProgress & { latticeDensity: number | null; done: boolean };

type Sheet = { occ: Uint8Array; F: Int32Array; maxB: number };
type Shape = { w: number; h: number; rs: Int32Array; d: Int32Array };
type Member = { R: Shape; ri: number; x: number; y: number };
type Comp = Shape & { mem: Member[] };
type Lat = { dx: number; ox: number; dy: number };
type Attempt = { pl: RawPlacement[]; n: number; un: number; score: number; order: number[]; fo: number[]; mk: number[][] };

const MAX_SHEETS = 60;

class Engine {
  readonly W: number;
  readonly H: number;
  readonly mc: number;
  readonly LG: RasterRot[][];
  readonly QTY: number[];
  readonly FILL: boolean;
  private readonly deadlineMs: number;
  private readonly maxTries: number;
  private readonly rng: () => number;
  private readonly now: () => number;
  private TB: boolean[] = [];
  private MK: number[][] | null = null;
  private tpl: Sheet | null = null;
  private latDensity: number | null = null;

  constructor(readonly job: NestJob) {
    this.W = job.W;
    this.H = job.H;
    this.mc = job.mc;
    this.LG = job.logos;
    this.QTY = job.qty;
    this.FILL = job.fill;
    this.deadlineMs = job.budgetMs;
    this.maxTries = job.maxTries ?? Infinity;
    this.rng = mulberry32(job.seed ?? 1);
    this.now = job.now ?? Date.now;
  }

  /* ---------- tấm ---------- */

  private rec(sh: Sheet, y: number): void {
    const W = this.W;
    const o = y * W;
    const { occ, F } = sh;
    let fr = 0;
    let oc = 0;
    for (let x = W - 1; x >= 0; x--) {
      if (occ[o + x]) {
        oc++;
        fr = 0;
        F[o + x] = -oc;
      } else {
        fr++;
        oc = 0;
        F[o + x] = fr;
      }
    }
  }

  private newSheet(): Sheet {
    if (!this.tpl) {
      const { W, H, mc } = this;
      const occ = new Uint8Array(W * H);
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (x < mc || y < mc || x >= W - mc || y >= H - mc) occ[y * W + x] = 1;
      this.tpl = { occ, F: new Int32Array(W * H), maxB: 0 };
      for (let y = 0; y < H; y++) this.rec(this.tpl, y);
    }
    return { occ: this.tpl.occ.slice(), F: this.tpl.F.slice(), maxB: 0 };
  }

  /** 0 = đặt vừa; ngược lại là số ô cần dịch sang phải để vượt chỗ vướng đầu tiên. */
  private fits(F: Int32Array, R: Shape, gx: number, gy: number): number {
    const W = this.W;
    const { rs, d } = R;
    for (let r = 0; r < R.h; r++) {
      const o = (gy + r) * W + gx;
      for (let i = rs[r]; i < rs[r + 1]; i += 2) {
        const s = d[i];
        const len = d[i + 1] - s;
        const f = F[o + s];
        if (f < len) return f > 0 ? f + 1 : -f;
      }
    }
    return 0;
  }

  private find(sh: Sheet, R: Shape, lim: number): [number, number] | null {
    const { W, H } = this;
    const F = sh.F;
    for (let gy = 0; gy + R.h <= H && gy + R.h < lim; gy++) {
      let gx = 0;
      while (gx + R.w <= W) {
        const k = this.fits(F, R, gx, gy);
        if (!k) return [gx, gy];
        gx += k;
      }
    }
    return null;
  }

  private mark(sh: Sheet, R: Shape, gx: number, gy: number): void {
    const W = this.W;
    for (let r = 0; r < R.h; r++) {
      const o = (gy + r) * W + gx;
      for (let i = R.rs[r]; i < R.rs[r + 1]; i += 2) sh.occ.fill(1, o + R.d[i], o + R.d[i + 1]);
      this.rec(sh, gy + r);
    }
    if (gy + R.h > sh.maxB) sh.maxB = gy + R.h;
  }

  /** Đặt logo `li` vào chỗ có đáy thấp nhất trong các góc xoay được phép. */
  private place(sh: Sheet, li: number): [number, number, number] | null {
    const rots = this.LG[li];
    const mk = this.MK && this.MK[li];
    let best: [number, number, number] | null = null;
    let lim = Infinity;
    for (let ri = 0; ri < rots.length; ri++) {
      if (mk && !mk[ri]) continue;
      const p = this.find(sh, rots[ri], lim);
      if (p) {
        lim = p[1] + rots[ri].h;
        best = [ri, p[0], p[1]];
      }
    }
    if (!best) return null;
    this.mark(sh, rots[best[0]], best[1], best[2]);
    return best;
  }

  /* ---------- mẫu lặp cho các bản giống nhau ---------- */

  private collide(A: Shape, ax: number, ay: number, B: Shape, bx: number, by: number): boolean {
    const y0 = Math.max(ay, by);
    const y1 = Math.min(ay + A.h, by + B.h);
    if (y0 >= y1 || ax + A.w <= bx || bx + B.w <= ax) return false;
    for (let y = y0; y < y1; y++) {
      let i = A.rs[y - ay];
      let j = B.rs[y - by];
      const ie = A.rs[y - ay + 1];
      const je = B.rs[y - by + 1];
      while (i < ie && j < je) {
        const as = A.d[i] + ax;
        const ae = A.d[i + 1] + ax;
        const bs = B.d[j] + bx;
        const be = B.d[j + 1] + bx;
        if (as < be && bs < ae) return true;
        if (ae <= be) i += 2;
        else j += 2;
      }
    }
    return false;
  }

  private comp(memIn: Member[]): Comp {
    const mx = Math.min(...memIn.map((m) => m.x));
    const my = Math.min(...memIn.map((m) => m.y));
    const mem = memIn.map((m) => ({ ...m, x: m.x - mx, y: m.y - my }));
    const w = Math.max(...mem.map((m) => m.x + m.R.w));
    const h = Math.max(...mem.map((m) => m.y + m.R.h));
    const occ = new Uint8Array(w * h);
    for (const m of mem) {
      for (let r = 0; r < m.R.h; r++) {
        const o = (m.y + r) * w + m.x;
        for (let i = m.R.rs[r]; i < m.R.rs[r + 1]; i += 2) occ.fill(1, o + m.R.d[i], o + m.R.d[i + 1]);
      }
    }
    const rs = new Int32Array(h + 1);
    const d: number[] = [];
    for (let y = 0; y < h; y++) {
      rs[y] = d.length;
      let x = 0;
      while (x < w) {
        while (x < w && !occ[y * w + x]) x++;
        if (x >= w) break;
        const s0 = x;
        while (x < w && occ[y * w + x]) x++;
        d.push(s0, x);
      }
    }
    rs[h] = d.length;
    return { w, h, rs, d: Int32Array.from(d), mem };
  }

  /** Tìm mạng lưới (dx, ox, dy) dày nhất để nhân đơn vị `U` ra khắp tấm. */
  private lat(U: Comp, dl: number): Lat {
    let d0 = 1;
    while (d0 <= U.w && this.collide(U, 0, 0, U, d0, 0)) d0++;
    let best: Lat | null = null;
    const st = Math.max(1, Math.round(d0 / 10));
    for (let dx = d0; dx <= Math.round(d0 * 1.4) + 1; dx += st) {
      if (this.now() > dl) break;
      let okx = true;
      for (let k = 2; k * dx < U.w && okx; k++) if (this.collide(U, 0, 0, U, k * dx, 0)) okx = false;
      if (!okx) continue;
      const os = Math.max(1, Math.round(dx / 32));
      for (let ox = 0; ox < dx; ox += os) {
        for (let dy = 1; dy <= U.h; dy++) {
          if (best && dx * dy >= best.dx * best.dy) break;
          let ok = true;
          for (let j = 1; ok && (j === 1 || j * dy < U.h); j++) {
            const sx = j * ox;
            const k0 = Math.floor((-U.w - sx) / dx);
            const k1 = Math.ceil((U.w - sx) / dx);
            for (let k = k0; k <= k1 && ok; k++) if (this.collide(U, 0, 0, U, sx + k * dx, j * dy)) ok = false;
          }
          if (ok) {
            best = { dx, ox, dy };
            break;
          }
        }
      }
    }
    return best ?? { dx: Math.max(d0, U.w), ox: 0, dy: U.h };
  }

  /** Trượt B sát A theo trục x (dir = 1) hoặc y (dir = 0) tới khi chạm. */
  private slide(A: Shape, B: Shape, o: number, dir: 1 | 0): number {
    if (dir) {
      let x = A.w;
      while (x > -B.w && !this.collide(A, 0, 0, B, x - 1, o)) x--;
      return x;
    }
    let y = A.h;
    while (y > -B.h && !this.collide(A, 0, 0, B, o, y - 1)) y--;
    return y;
  }

  /** Ghép hai hình (xoay ri và rj) khít nhau thành một đơn vị. */
  private pairs(rots: RasterRot[], ri: number, rj: number, dl: number): Comp[] {
    const A = rots[ri];
    const B = rots[rj];
    const out: Comp[] = [];
    for (const dir of [1, 0] as const) {
      const L = dir ? A.h : A.w;
      const M = dir ? B.h : B.w;
      const st = Math.max(1, Math.round((L + M) / 40));
      const cs: { a: number; bx: number; by: number }[] = [];
      for (let o = -M + 1; o < L; o += st) {
        if (this.now() > dl) break;
        const v = this.slide(A, B, o, dir);
        const bx = dir ? v : o;
        const by = dir ? o : v;
        const w = Math.max(A.w, bx + B.w) - Math.min(0, bx);
        const h = Math.max(A.h, by + B.h) - Math.min(0, by);
        cs.push({ a: w * h, bx, by });
      }
      cs.sort((p, q) => p.a - q.a);
      for (const c of cs.slice(0, 2))
        out.push(
          this.comp([
            { R: A, ri, x: 0, y: 0 },
            { R: B, ri: rj, x: c.bx, y: c.by },
          ]),
        );
    }
    return out;
  }

  private attemptLat(c: { U: Comp; L: Lat }, sx0: number, sy0: number): Attempt {
    const { W, H } = this;
    const { U } = c;
    const { dx, ox, dy } = c.L;
    const sheets: Sheet[] = [];
    const pl: RawPlacement[] = [];
    const need = this.QTY[0];
    const FILL = this.FILL;
    let placed = 0;
    this.MK = null;
    const put = (sh: Sheet, si: number, R: Shape, ri: number, gx: number, gy: number) => {
      this.mark(sh, R, gx, gy);
      pl.push([si, 0, ri, gx, gy, placed >= need ? 1 : 0]);
      placed++;
    };
    const ok = (sh: Sheet, R: Shape, gx: number, gy: number) => gx >= 0 && gy >= 0 && gx + R.w <= W && gy + R.h <= H && !this.fits(sh.F, R, gx, gy);
    while (sheets.length < MAX_SHEETS && (placed < need || (FILL && sheets.length === 0))) {
      const sh = this.newSheet();
      const si = sheets.length;
      sheets.push(sh);
      const lim = () => (si > 0 || !FILL) && placed >= need;
      for (let j = -Math.ceil(U.h / dy) - 1; ; j++) {
        const y = sy0 + j * dy;
        if (y >= H || lim()) break;
        let x = ((((sx0 + j * ox) % dx) + dx) % dx) - dx * Math.ceil(U.w / dx + 1);
        for (; x < W && !lim(); x += dx) {
          if (ok(sh, U, x, y) && (FILL || need - placed >= U.mem.length)) {
            for (const m of U.mem) put(sh, si, m.R, m.ri, x + m.x, y + m.y);
          } else {
            for (const m of U.mem) {
              if (lim()) break;
              if (ok(sh, m.R, x + m.x, y + m.y)) put(sh, si, m.R, m.ri, x + m.x, y + m.y);
            }
          }
        }
      }
      while (FILL ? si === 0 : placed < need) {
        const b = this.place(sh, 0);
        if (!b) break;
        pl.push([si, 0, b[0], b[1], b[2], placed >= need ? 1 : 0]);
        placed++;
      }
      if (!FILL && placed < need && sh.maxB === 0) {
        sheets.pop();
        break;
      }
    }
    const n = sheets.length;
    const last = n ? sheets[n - 1].maxB : 0;
    const un = Math.max(0, need - placed);
    const score = FILL ? -pl.length * 1e7 + last : un * 1e12 + n * 1e8 + last;
    return { pl, n, un, score, order: [], fo: [], mk: [] };
  }

  private latticeSearch(T0: number, best: () => Attempt, post: (r: Attempt, tries: number) => void): number {
    const rots = this.LG[0];
    const nr = rots.length;
    const dl = T0 + this.deadlineMs;
    const idx = nr > 8 ? [...Array(8)].map((_, i) => Math.round((i * nr) / 8)) : [...Array(nr)].map((_, i) => i);
    const cands = idx.map((ri) => this.comp([{ R: rots[ri], ri, x: 0, y: 0 }]));
    if (nr % 2 === 0) for (const ri of idx.filter((i) => i < nr / 2)) cands.push(...this.pairs(rots, ri, ri + nr / 2, dl));
    const L: { U: Comp; L: Lat; den: number }[] = [];
    for (const U of cands) {
      if (this.now() > dl) break;
      const l = this.lat(U, dl);
      L.push({ U, L: l, den: U.mem.length / (l.dx * l.dy) });
    }
    L.sort((a, b) => b.den - a.den);
    if (L.length) {
      this.latDensity = L[0].den;
      this.job.onLattice?.(L[0].den);
    }
    let tries = 0;
    for (const c of L.slice(0, 5)) {
      for (const [fx, fy] of [
        [0, 0],
        [0.5, 0],
        [0, 0.5],
        [0.5, 0.5],
        [0.25, 0.25],
        [0.75, 0.75],
      ]) {
        if (this.now() > dl || tries >= this.maxTries || this.job.shouldStop?.()) return tries;
        const r = this.attemptLat(c, Math.round(fx * c.L.dx), Math.round(fy * c.L.dy));
        tries++;
        const b = best();
        r.order = b.order;
        r.fo = b.fo;
        r.mk = b.mk;
        post(r, tries);
      }
    }
    return tries;
  }

  /* ---------- xếp tham lam nhiều tấm ---------- */

  private attempt(order: number[], fo: number[]): Attempt {
    const sheets: Sheet[] = [];
    const pl: RawPlacement[] = [];
    let un = 0;
    for (const li of order) {
      if (this.TB[li]) {
        un++;
        continue;
      }
      let ok = false;
      for (let si = 0; si < sheets.length; si++) {
        const b = this.place(sheets[si], li);
        if (b) {
          pl.push([si, li, b[0], b[1], b[2], 0]);
          ok = true;
          break;
        }
      }
      if (!ok) {
        if (sheets.length >= MAX_SHEETS) {
          un++;
          continue;
        }
        const sh = this.newSheet();
        sheets.push(sh);
        const b = this.place(sh, li);
        if (b) pl.push([sheets.length - 1, li, b[0], b[1], b[2], 0]);
        else {
          un++;
          sheets.pop();
        }
      }
    }
    if (this.FILL && fo.length) {
      if (!sheets.length) sheets.push(this.newSheet());
      let any = true;
      while (any) {
        any = false;
        for (const li of fo) {
          const b = this.place(sheets[0], li);
          if (b) {
            pl.push([0, li, b[0], b[1], b[2], 1]);
            any = true;
          }
        }
      }
    }
    const n = sheets.length;
    const last = n ? sheets[n - 1].maxB : 0;
    const score = this.FILL ? -pl.length * 1e7 + last : un * 1e12 + n * 1e8 + last;
    return { pl, n, un, score, order, fo, mk: [] };
  }

  private shuffle<T>(a: T[]): T[] {
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(this.rng() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  run(): NestOutcome {
    const job = this.job;
    const T0 = this.now();
    const { LG, QTY, FILL } = this;
    this.TB = LG.map((rots) => {
      const sh = this.newSheet();
      for (const R of rots) if (this.find(sh, R, Infinity)) return false;
      return true;
    });
    const base: number[] = [];
    QTY.forEach((q, i) => {
      for (let k = 0; k < q; k++) base.push(i);
    });
    const byArea = (a: number, b: number) => LG[b][0].cnt - LG[a][0].cnt;
    base.sort(byArea);
    const fo0 = LG.map((_, i) => i)
      .filter((i) => !this.TB[i])
      .sort(byArea);
    const order = job.order && job.order.length === base.length ? job.order : base;
    const all = LG.map((r) => r.map(() => 1));
    this.MK = all;
    let best = this.attempt(order, fo0);
    best.order = order;
    best.fo = fo0;
    best.mk = all;
    let tries = 1;
    const progress = (): NestProgress => ({ pl: best.pl, n: best.n, un: best.un, tb: this.TB, order: best.order, tries, elapsedMs: this.now() - T0 });
    job.onBest?.(progress());

    if (LG.length === 1 && !this.TB[0] && (QTY[0] > 1 || FILL)) {
      tries += this.latticeSearch(
        T0,
        () => best,
        (r) => {
          if (r.score < best.score) {
            best = r;
            job.onBest?.(progress());
          }
        },
      );
      this.MK = all;
    }

    let tick = this.now();
    const nr = LG[0] ? LG[0].length : 1;
    while (this.now() - T0 < this.deadlineMs && tries < this.maxTries && !job.shouldStop?.()) {
      if (base.length < 2 && !(FILL && fo0.length > 1) && nr < 2) break;
      const o = best.order.slice();
      if (o.length > 1 && this.rng() < 0.7) {
        const k = 1 + Math.floor(this.rng() * 3);
        for (let j = 0; j < k; j++) {
          const a = Math.floor(this.rng() * o.length);
          const b = Math.floor(this.rng() * o.length);
          [o[a], o[b]] = [o[b], o[a]];
        }
      }
      const fo = FILL ? (this.rng() < 0.5 ? this.shuffle(best.fo.slice()) : best.fo) : fo0;
      let mk = best.mk;
      if (nr > 1 && this.rng() < 0.5) {
        mk = mk.map((x) => x.slice());
        const li = Math.floor(this.rng() * mk.length);
        if (this.rng() < 0.2) mk[li] = mk[li].map(() => 1);
        else {
          let m: number[];
          do m = mk[li].map(() => (this.rng() < 0.5 ? 1 : 0));
          while (!m.some(Boolean));
          mk[li] = m;
        }
      }
      this.MK = mk;
      const r = this.attempt(o, fo);
      tries++;
      r.order = o;
      r.fo = fo;
      r.mk = mk;
      if (r.score < best.score) {
        best = r;
        job.onBest?.(progress());
      } else if (r.score === best.score) best = r;
      const t = this.now();
      if (t - tick > 250) {
        tick = t;
        job.onTick?.(tries, t - T0);
      }
    }
    return { ...progress(), latticeDensity: this.latDensity, done: true };
  }
}

/** Chạy bộ máy xếp hình tới khi hết thời gian hoặc hết số lần thử. */
export function runNest(job: NestJob): NestOutcome {
  return new Engine(job).run();
}
