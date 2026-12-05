import { describe, expect, it } from "vitest";
import { parseCommand, PUBLIC_COMMANDS } from "./commands";

describe("parseCommand", () => {
  it("nhận lệnh có dấu, không dấu, có @tên bot và tham số", () => {
    expect(parseCommand("/ghépnối")).toEqual({ name: "pair", args: "" });
    expect(parseCommand("/status@MyBot abc")).toEqual({ name: "status", args: "abc" });
    expect(parseCommand("/MOI")).toEqual({ name: "reset", args: "" });
  });

  it("chữ thường hoặc lệnh lạ thì không phải lệnh", () => {
    expect(parseCommand("xin chào")).toBeNull();
    expect(parseCommand("/khongco")).toBeNull();
  });

  it("các lệnh khách từng dùng (/nhanvien, /cho, /xong) không còn", () => {
    expect(parseCommand("/nhanvien")).toBeNull();
    expect(parseCommand("/cho")).toBeNull();
    expect(parseCommand("/xong")).toBeNull();
  });
});

describe("quyền dùng lệnh", () => {
  it("người chưa ghép nối chỉ được xin ghép nối", () => {
    expect([...PUBLIC_COMMANDS]).toEqual(["pair"]);
  });
});
