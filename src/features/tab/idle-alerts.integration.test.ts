import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { createTestDb, type TestDb } from "@/features/shared/test-pglite";
import { sendIdleTabAlerts, IDLE_TAB_EVENT } from "./idle-alerts";

const VENUE = "idle-venue";
// Real clock: dispatch checks quiet hours against wall time, so the window must cover it.
const NOW = Date.now();
const ago = (m: number) => new Date(NOW - m * 60_000);

// A quiet window that covers NOW in UTC (±30 min), so the user is "asleep".
function quietWindowAroundNow() {
  const hhmm = (ms: number) => new Date(ms).toISOString().slice(11, 16);
  return { startTime: hhmm(NOW - 30 * 60_000), endTime: hhmm(NOW + 30 * 60_000), timezone: "UTC" };
}

describe("idle-table alerts (integration)", () => {
  let testDb: TestDb;
  let raw: TestDb["rawClient"];

  beforeAll(async () => {
    testDb = await createTestDb();
    raw = testDb.rawClient;
    await raw.organization.create({ data: { id: VENUE, name: VENUE, slug: `slug-${VENUE}` } });
    await raw.venue.create({
      data: {
        id: VENUE, address: "1 Test St", city: "Testville", timezone: "UTC", currency: "CAD",
        openingHours: [], serviceFees: [], guestLocale: "en",
        slaThresholds: { orderWarnMinutes: 6, orderCriticalMinutes: 12, helpWarnMinutes: 4, helpCriticalMinutes: 8 },
        floorMap: { width: 16, height: 9 }, autoApproveGuests: false, logoInitials: "T",
        lastCallAutoFlagTables: true,
      },
    });
    await raw.tenant.create({ data: { id: VENUE, name: VENUE, slug: `t-${VENUE}`, plan: "starter", status: "active" } });

    // Manager on a phone (not quiet), bartender who is in quiet hours.
    await raw.pushSubscription.create({ data: { venueId: VENUE, userId: "mgr", endpoint: "https://push.test/mgr", keys: { p256dh: "k", auth: "a" } } });
    await raw.pushSubscription.create({ data: { venueId: VENUE, userId: "bar", endpoint: "https://push.test/bar", keys: { p256dh: "k", auth: "a" } } });
    await raw.userQuietHours.create({ data: { venueId: VENUE, userId: "bar", ...quietWindowAroundNow() } });

    // Two approved tables opened 90 min ago with no activity since.
    await raw.guestSession.create({ data: { id: "idle-s1", venueId: VENUE, tableId: "t1", tableCode: "VIP-07", zoneName: "Main", displayName: "Guest A", partySize: 4, status: "approved", createdAt: ago(45) } });
    await raw.guestSession.create({ data: { id: "idle-s2", venueId: VENUE, tableId: "t2", tableCode: "BAR-02", zoneName: "Main", displayName: "Guest B", partySize: 2, status: "approved", createdAt: ago(45) } });
    // A table that is active: an order 5 minutes ago.
    await raw.guestSession.create({ data: { id: "idle-s3", venueId: VENUE, tableId: "t3", tableCode: "ACT-01", zoneName: "Main", displayName: "Guest C", partySize: 2, status: "approved", createdAt: ago(90) } });
    await raw.order.create({
      data: {
        venueId: VENUE, code: "A-001", sessionId: "idle-s3", tableId: "t3", tableCode: "ACT-01", zoneId: "z", zoneName: "Main",
        guestName: "Guest C", subtotalCents: 1000, totalCents: 1000, totalFeeCents: 0, tipCents: 0,
        status: "delivered", placedAt: ago(5),
      },
    });
  });

  afterAll(async () => {
    await testDb?.teardown();
  });

  it("alerts once per idle table and skips the active one", async () => {
    const result = await sendIdleTabAlerts(raw, VENUE, NOW);
    expect(result.idle).toBe(2);
    // Two idle tables, one non-quiet manager device. The bartender is in quiet hours.
    expect(result.delivered).toBe(2);

    const logs = await raw.notificationLog.findMany({ where: { venueId: VENUE, template: IDLE_TAB_EVENT } });
    expect(logs.every((l) => l.recipient === "https://push.test/mgr")).toBe(true);
    expect(JSON.stringify(logs)).not.toContain("Guest A"); // no guest names on lock screens
  });

  it("does not repeat the same alert on the next run (idempotent per session + severity)", async () => {
    const result = await sendIdleTabAlerts(raw, VENUE, NOW + 60_000);
    expect(result.delivered).toBe(0);
  });

  it("alerts again when a table escalates to critical", async () => {
    const result = await sendIdleTabAlerts(raw, VENUE, NOW + 35 * 60_000);
    // The two warned tables cross to critical (2 new alerts). The active table
    // has now been quiet 40 min, so it gets its first warning (1 more).
    expect(result.delivered).toBe(3);
  });

  it("holds pushes to a user inside their quiet hours", async () => {
    const logs = await raw.notificationLog.findMany({ where: { venueId: VENUE, template: IDLE_TAB_EVENT } });
    expect(logs.some((l) => l.recipient === "https://push.test/bar")).toBe(false);
  });
});
