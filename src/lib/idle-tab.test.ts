import { describe, it, expect } from "vitest";
import { findIdleTabs, idleSeverity, idleThresholdsFor, IDLE_TAB_WARN_MINUTES, IDLE_TAB_CRITICAL_MINUTES } from "./idle-tab";

const NOW = Date.parse("2026-12-26T02:00:00Z");
const minutesAgo = (m: number) => new Date(NOW - m * 60_000).toISOString();

describe("idleSeverity", () => {
  it("stays quiet below the warning threshold", () => {
    expect(idleSeverity(IDLE_TAB_WARN_MINUTES - 1)).toBeNull();
  });
  it("warns at the warning threshold and goes critical at the critical one", () => {
    expect(idleSeverity(IDLE_TAB_WARN_MINUTES)).toBe("warning");
    expect(idleSeverity(IDLE_TAB_CRITICAL_MINUTES - 1)).toBe("warning");
    expect(idleSeverity(IDLE_TAB_CRITICAL_MINUTES)).toBe("critical");
  });
});

describe("findIdleTabs", () => {
  it("flags an approved table whose last order is past the warning threshold", () => {
    const idle = findIdleTabs(
      [{ id: "s1", createdAt: minutesAgo(120), status: "approved" }],
      [{ sessionId: "s1", at: minutesAgo(40) }],
      NOW,
    );
    expect(idle).toHaveLength(1);
    expect(idle[0]).toMatchObject({ sessionId: "s1", severity: "warning" });
  });

  it("uses the most recent activity across orders, requests and ledger rows", () => {
    const idle = findIdleTabs(
      [{ id: "s1", createdAt: minutesAgo(180), status: "approved" }],
      [
        { sessionId: "s1", at: minutesAgo(90) },
        { sessionId: "s1", at: minutesAgo(5) }, // a help request five minutes ago
      ],
      NOW,
    );
    expect(idle).toEqual([]);
  });

  it("measures a brand-new session from when it opened, not from zero", () => {
    const idle = findIdleTabs(
      [{ id: "s1", createdAt: minutesAgo(45), status: "approved" }],
      [],
      NOW,
    );
    expect(idle[0]?.severity).toBe("warning");
  });

  it("ignores sessions that are not approved (pending, closed, closure requested)", () => {
    const idle = findIdleTabs(
      [
        { id: "p", createdAt: minutesAgo(90), status: "pending" },
        { id: "c", createdAt: minutesAgo(90), status: "closed" },
        { id: "r", createdAt: minutesAgo(90), status: "closure_requested" },
      ],
      [],
      NOW,
    );
    expect(idle).toEqual([]);
  });

  it("escalates to critical past an hour and sorts the most idle first", () => {
    const idle = findIdleTabs(
      [
        { id: "a", createdAt: minutesAgo(200), status: "approved" },
        { id: "b", createdAt: minutesAgo(200), status: "approved" },
      ],
      [{ sessionId: "a", at: minutesAgo(40) }, { sessionId: "b", at: minutesAgo(75) }],
      NOW,
    );
    expect(idle.map((t) => [t.sessionId, t.severity])).toEqual([["b", "critical"], ["a", "warning"]]);
  });

  it("does not let an activity row from another session keep this one awake", () => {
    const idle = findIdleTabs(
      [{ id: "s1", createdAt: minutesAgo(120), status: "approved" }],
      [{ sessionId: "s2", at: minutesAgo(1) }, { sessionId: null, at: minutesAgo(1) }],
      NOW,
    );
    expect(idle[0]?.sessionId).toBe("s1");
  });
});

describe("venue idle thresholds", () => {
  it("uses the venue's warning and critical minutes when set", () => {
    const thresholds = idleThresholdsFor({ idleTabWarnMinutes: 10, idleTabCriticalMinutes: 20 });
    const idle = findIdleTabs(
      [{ id: "s1", createdAt: minutesAgo(120), status: "approved" }],
      [{ sessionId: "s1", at: minutesAgo(25) }],
      NOW,
      thresholds,
    );
    expect(idle[0]?.severity).toBe("critical");
  });

  it("falls back to the defaults for a venue with no idle settings", () => {
    expect(idleThresholdsFor({})).toEqual({ warnMinutes: IDLE_TAB_WARN_MINUTES, criticalMinutes: IDLE_TAB_CRITICAL_MINUTES });
  });
});
