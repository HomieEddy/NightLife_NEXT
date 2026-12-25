import { describe, it, expect } from "vitest";
import { isInQuietHours } from "./quiet-hours";

// 2026-12-26 03:30 in Toronto (EST, UTC-5) is 08:30 UTC.
const at = (iso: string) => new Date(iso);

describe("isInQuietHours", () => {
  it("holds pushes inside a same-day window", () => {
    const w = { startTime: "02:00", endTime: "06:00", timezone: "America/Toronto" };
    expect(isInQuietHours(w, at("2026-12-26T08:30:00Z"))).toBe(true); // 03:30 local
    expect(isInQuietHours(w, at("2026-12-26T11:30:00Z"))).toBe(false); // 06:30 local
  });

  it("handles a window that crosses midnight", () => {
    const w = { startTime: "23:00", endTime: "07:00", timezone: "America/Toronto" };
    expect(isInQuietHours(w, at("2026-12-26T03:30:00Z"))).toBe(false); // 22:30 local, before start
    expect(isInQuietHours(w, at("2026-12-26T04:30:00Z"))).toBe(true); // 23:30 local
    expect(isInQuietHours(w, at("2026-12-26T06:30:00Z"))).toBe(true); // 01:30 local
    expect(isInQuietHours(w, at("2026-12-26T16:00:00Z"))).toBe(false); // 11:00 local
  });

  it("uses the user's timezone, not the server's", () => {
    const w = { startTime: "02:00", endTime: "06:00", timezone: "UTC" };
    expect(isInQuietHours(w, at("2026-12-26T08:30:00Z"))).toBe(false);
  });

  it("fails open on a malformed window or unknown timezone", () => {
    expect(isInQuietHours({ startTime: "bad", endTime: "06:00", timezone: "UTC" }, at("2026-12-26T03:00:00Z"))).toBe(false);
    expect(isInQuietHours({ startTime: "02:00", endTime: "06:00", timezone: "Mars/Olympus" }, at("2026-12-26T03:00:00Z"))).toBe(false);
  });
});
