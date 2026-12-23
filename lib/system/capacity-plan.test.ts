import { describe, expect, it } from "vitest";
import {
  addSample,
  CAPACITY_LOG_MAX,
  cpuLevel,
  daysUntilFull,
  diskLevel,
  fmtBytes,
  fmtDelta,
  fmtDuration,
  GB,
  growthOver,
  MB,
  memLevel,
  pct,
  topFolder,
  topGroups,
  type CapacitySample,
} from "./capacity-plan";

const DAY = 24 * 3600_000;
const T0 = Date.UTC(2026, 11, 1, 5);
/** mẫu của ngày thứ `n` (tính từ 01/12/2026): ổ đĩa đã dùng `diskGb` GB trên 60 GB, CSDL `dbMb` MB */
const sample = (n: number, diskGb: number, dbMb: number | null = 500): CapacitySample => ({
  day: new Date(T0 + n * DAY).toISOString().slice(0, 10),
  at: T0 + n * DAY,
  diskUsed: diskGb * GB,
  diskTotal: 60 * GB,
  dbBytes: dbMb === null ? null : dbMb * MB,
});

describe("fmtBytes", () => {
  it("chọn đơn vị vừa mắt, số lẻ theo kiểu Việt Nam", () => {
    expect(fmtBytes(0)).toBe("0 B");
    expect(fmtBytes(900)).toBe("900 B");
    expect(fmtBytes(12 * 1024)).toBe("12 KB");
    expect(fmtBytes(1.5 * MB)).toBe("1,5 MB");
    expect(fmtBytes(350 * MB)).toBe("350 MB");
    expect(fmtBytes(3.84 * GB)).toBe("3,8 GB");
    expect(fmtBytes(58.4 * GB)).toBe("58,4 GB");
    expect(fmtBytes(250 * GB)).toBe("250 GB");
    // từ 1000 thì lên đơn vị lớn hơn, không viết "1.013 MB"
    expect(fmtBytes(1013 * MB)).toBe("1 GB");
    expect(fmtBytes(1000)).toBe("1 KB");
  });
  it("số âm coi như 0", () => {
    expect(fmtBytes(-5)).toBe("0 B");
  });
});

describe("fmtDuration, fmtDelta, pct", () => {
  it("thời gian chạy", () => {
    expect(fmtDuration(40)).toBe("40 giây");
    expect(fmtDuration(8 * 60)).toBe("8 phút");
    expect(fmtDuration(5 * 3600 + 20 * 60)).toBe("5 giờ 20 phút");
    expect(fmtDuration(3 * 3600)).toBe("3 giờ");
    expect(fmtDuration(12 * 86400 + 3 * 3600)).toBe("12 ngày 3 giờ");
    expect(fmtDuration(2 * 86400)).toBe("2 ngày");
  });
  it("mức thay đổi có dấu; thay đổi dưới 1 KB coi là không đổi", () => {
    expect(fmtDelta(1.2 * GB)).toBe("+1,2 GB");
    expect(fmtDelta(-300 * MB)).toBe("-300 MB");
    expect(fmtDelta(100)).toBe("không đổi");
  });
  it("phần trăm nằm trong 0 đến 100, tổng bằng 0 thì là 0", () => {
    expect(pct(15, 60)).toBe(25);
    expect(pct(70, 60)).toBe(100);
    expect(pct(5, 0)).toBe(0);
  });
});

describe("xếp mức", () => {
  it("ổ đĩa: sắp hết đúng theo ngưỡng cảnh báo quản lý (dưới 2 GB, hoặc dưới 10% mà cũng dưới 10 GB)", () => {
    expect(diskLevel(1.5 * GB, 60 * GB)).toBe("danger");
    expect(diskLevel(5 * GB, 60 * GB)).toBe("danger"); // 8,3% và dưới 10 GB
    expect(diskLevel(15 * GB, 200 * GB)).toBe("warn"); // 7,5% nhưng còn 15 GB: chưa tới ngưỡng cảnh báo
  });
  it("ổ đĩa: trống dưới 20% thì cần để ý, còn lại là ổn", () => {
    expect(diskLevel(9 * GB, 60 * GB)).toBe("warn");
    expect(diskLevel(30 * GB, 60 * GB)).toBe("ok");
    expect(diskLevel(0, 0)).toBe("ok");
  });
  it("RAM: còn dưới 250 MB là sắp hết, dưới 15% là cần để ý", () => {
    expect(memLevel(200 * MB, 4 * GB)).toBe("danger");
    expect(memLevel(500 * MB, 4 * GB)).toBe("warn");
    expect(memLevel(2 * GB, 4 * GB)).toBe("ok");
  });
  it("CPU: từ 70% cần để ý, từ 90% quá tải", () => {
    expect(cpuLevel(35)).toBe("ok");
    expect(cpuLevel(70)).toBe("warn");
    expect(cpuLevel(95)).toBe("danger");
  });
});

describe("sổ mẫu theo ngày", () => {
  it("mẫu cùng ngày thì thay bằng mẫu mới nhất, mỗi ngày chỉ một mẫu", () => {
    const log = addSample([sample(0, 20)], { ...sample(0, 21), at: T0 + 3600_000 });
    expect(log).toHaveLength(1);
    expect(log[0].diskUsed).toBe(21 * GB);
  });
  it("sổ xếp theo ngày dù thêm lộn thứ tự", () => {
    const log = addSample(addSample([sample(2, 22)], sample(0, 20)), sample(1, 21));
    expect(log.map((s) => s.diskUsed / GB)).toEqual([20, 21, 22]);
  });
  it("chỉ giữ số ngày gần nhất trong giới hạn", () => {
    let log: CapacitySample[] = [];
    for (let n = 0; n < CAPACITY_LOG_MAX + 5; n++) log = addSample(log, sample(n, 20));
    expect(log).toHaveLength(CAPACITY_LOG_MAX);
    expect(log[0].at).toBe(T0 + 5 * DAY);
  });
});

describe("growthOver", () => {
  const log = [sample(0, 20, 400), sample(10, 22, 450), sample(23, 24, 500), sample(27, 25, 520), sample(30, 26, 550)];

  it("7 ngày: so mẫu mới nhất với mẫu cũ nhất trong 7 ngày gần đây", () => {
    const g = growthOver(log, 7)!;
    expect(g.spanDays).toBe(7); // mẫu ngày 23 và ngày 30
    expect(g.diskDelta).toBe(2 * GB);
    expect(g.diskPerDay).toBeCloseTo((2 * GB) / 7);
    expect(g.dbDelta).toBe(50 * MB);
  });
  it("30 ngày: lấy tới mẫu đầu sổ", () => {
    const g = growthOver(log, 30)!;
    expect(g.spanDays).toBe(30);
    expect(g.diskDelta).toBe(6 * GB);
    expect(g.dbPerDay).toBeCloseTo((150 * MB) / 30);
  });
  it("sổ mới có vài ngày: khoảng 30 ngày dùng đúng số ngày đang có", () => {
    const g = growthOver([sample(0, 20), sample(2, 21)], 30)!;
    expect(g.spanDays).toBe(2);
    expect(g.diskPerDay).toBeCloseTo(GB / 2);
  });
  it("chưa đủ số liệu thì không nói gì: sổ rỗng, một mẫu, hoặc hai mẫu cách nhau chưa tới nửa ngày", () => {
    expect(growthOver([], 7)).toBeNull();
    expect(growthOver([sample(0, 20)], 7)).toBeNull();
    expect(growthOver([sample(0, 20), { ...sample(0, 21), day: "2026-12-02", at: T0 + 3600_000 }], 7)).toBeNull();
  });
  it("mẫu không đo được CSDL thì chỉ bỏ phần CSDL, phần ổ đĩa vẫn tính", () => {
    const g = growthOver([sample(0, 20, null), sample(5, 21, 500)], 7)!;
    expect(g.dbDelta).toBeNull();
    expect(g.dbPerDay).toBeNull();
    expect(g.diskDelta).toBe(GB);
  });
  it("dọn dữ liệu làm ổ đĩa nhẹ đi: mức tăng âm", () => {
    expect(growthOver([sample(0, 30), sample(5, 25)], 7)!.diskDelta).toBe(-5 * GB);
  });
});

describe("daysUntilFull", () => {
  it("còn trống chia cho mức tăng mỗi ngày", () => {
    expect(daysUntilFull(30 * GB, GB)).toBe(30);
    expect(daysUntilFull(10 * GB, 3 * GB)).toBe(3);
  });
  it("không tăng hoặc đang giảm thì không ước lượng", () => {
    expect(daysUntilFull(30 * GB, 0)).toBeNull();
    expect(daysUntilFull(30 * GB, -GB)).toBeNull();
  });
});

describe("kho ảnh", () => {
  it("topFolder: thư mục gốc của key; file nằm ngay gốc gom vào một nhóm", () => {
    expect(topFolder("mockups/abc/2026-11/x.webp")).toBe("mockups");
    expect(topFolder("zalo/in/a.jpg")).toBe("zalo");
    expect(topFolder("ping.txt")).toBe("(gốc)");
  });
  it("topGroups: xếp từ nặng tới nhẹ, phần đuôi gộp thành Khác", () => {
    const groups = [
      { name: "a", files: 1, bytes: 10 },
      { name: "b", files: 2, bytes: 50 },
      { name: "c", files: 3, bytes: 30 },
      { name: "d", files: 4, bytes: 5 },
    ];
    expect(topGroups(groups, 10).map((g) => g.name)).toEqual(["b", "c", "a", "d"]);
    const cut = topGroups(groups, 3);
    expect(cut.map((g) => g.name)).toEqual(["b", "c", "Khác (2 mục)"]);
    expect(cut[2]).toMatchObject({ files: 5, bytes: 15 });
  });
});
