/**
 * Idle-table push alerts. Finds approved sessions with no order, help request
 * or ledger entry for IDLE_TAB_WARN_MINUTES and pushes staff once per session
 * per severity (idempotency key = session + severity, so a table that goes
 * warning → critical alerts again, and nothing else repeats).
 *
 * Only alerts: no card hold or guest-facing action (guest payments are out of
 * scope). Who receives: every subscribed device whose user has not disabled
 * the IdleTabDetected push preference, outside their quiet hours.
 */
import type { PrismaClient } from "@prisma/client";
import { findIdleTabs, idleThresholdsFor } from "@/lib/idle-tab";
import { dispatchPush, resolveVenueLocale } from "@/features/notifications/dispatch";

export const IDLE_TAB_EVENT = "IdleTabDetected";

export async function sendIdleTabAlerts(
  prisma: PrismaClient,
  venueId: string,
  nowMs = Date.now(),
): Promise<{ considered: number; idle: number; delivered: number }> {
  const venue = await prisma.venue.findUnique({ where: { id: venueId }, select: { slaThresholds: true } });
  const thresholds = idleThresholdsFor((venue?.slaThresholds ?? {}) as Record<string, number>);

  const sessions = await prisma.guestSession.findMany({
    where: { venueId, status: "approved" },
    select: { id: true, createdAt: true, status: true, tableCode: true },
  });
  if (sessions.length === 0) return { considered: 0, idle: 0, delivered: 0 };

  const sessionIds = sessions.map((s) => s.id);
  const [orders, helpRequests, adjustments] = await Promise.all([
    prisma.order.findMany({
      where: { venueId, sessionId: { in: sessionIds } },
      select: { sessionId: true, placedAt: true },
    }),
    prisma.helpRequest.findMany({
      where: { sessionId: { in: sessionIds } },
      select: { sessionId: true, createdAt: true },
    }),
    prisma.tabAdjustment.findMany({
      where: { venueId, sessionId: { in: sessionIds } },
      select: { sessionId: true, createdAt: true },
    }),
  ]);

  const idle = findIdleTabs(
    sessions,
    [
      ...orders.map((o) => ({ sessionId: o.sessionId, at: o.placedAt })),
      ...helpRequests.map((h) => ({ sessionId: h.sessionId, at: h.createdAt })),
      ...adjustments.map((a) => ({ sessionId: a.sessionId, at: a.createdAt })),
    ],
    nowMs,
    thresholds,
  );

  const locale = await resolveVenueLocale(prisma, venueId);
  const tableCodeById = new Map(sessions.map((s) => [s.id, s.tableCode]));
  let delivered = 0;

  for (const tab of idle) {
    // Table code only: guest names stay out of lock-screen notifications.
    const tableCode = tableCodeById.get(tab.sessionId) ?? "?";
    const minutes = Math.round(tab.idleMinutes);
    const critical = tab.severity === "critical";
    const fr = locale === "fr";
    const result = await dispatchPush(prisma, {
      venueId,
      eventType: IDLE_TAB_EVENT,
      title: fr
        ? (critical ? "Table inactive — à vérifier" : "Table inactive")
        : (critical ? "Table idle — check in" : "Table idle"),
      body: fr
        ? `Table ${tableCode} — aucune commande ni demande depuis ${minutes} min`
        : `Table ${tableCode} — no order or request for ${minutes} min`,
      url: "/staff",
      locale,
      idempotencyKey: `${tab.sessionId}:${tab.severity}`,
    });
    delivered += result.sent;
  }

  return { considered: sessions.length, idle: idle.length, delivered };
}
