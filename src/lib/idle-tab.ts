/**
 * Idle-tab detection: an approved table with no order, help request or
 * ledger entry for a while is a possible walkout. Pure — callers pass the
 * session's activity rows, so the same rule drives the manager feed (client)
 * and the push job (server).
 */

// Defaults chosen for a nightclub floor: 30 min without a single order or
// request is worth a look; an hour is worth interrupting someone for.
export const IDLE_TAB_WARN_MINUTES = 30;
export const IDLE_TAB_CRITICAL_MINUTES = 60;

export interface IdleSessionInput {
  id: string;
  createdAt: Date | string;
  status: string;
}

/** Any row that proves the table is still engaged: an order, a help request, or a ledger entry. */
export interface TabActivityInput {
  sessionId: string | null;
  at: Date | string;
}

export interface IdleTab {
  sessionId: string;
  severity: "warning" | "critical";
  idleMinutes: number;
  lastActivityAt: number;
}

const IDLE_ELIGIBLE_STATUSES = new Set(["approved"]);

export interface IdleThresholds {
  warnMinutes: number;
  criticalMinutes: number;
}

/** Venue setting when present, otherwise the defaults above. */
export function idleThresholdsFor(venue: { idleTabWarnMinutes?: number; idleTabCriticalMinutes?: number }): IdleThresholds {
  return {
    warnMinutes: venue.idleTabWarnMinutes ?? IDLE_TAB_WARN_MINUTES,
    criticalMinutes: venue.idleTabCriticalMinutes ?? IDLE_TAB_CRITICAL_MINUTES,
  };
}

export function idleSeverity(
  idleMinutes: number,
  thresholds: IdleThresholds = { warnMinutes: IDLE_TAB_WARN_MINUTES, criticalMinutes: IDLE_TAB_CRITICAL_MINUTES },
): IdleTab["severity"] | null {
  if (idleMinutes >= thresholds.criticalMinutes) return "critical";
  if (idleMinutes >= thresholds.warnMinutes) return "warning";
  return null;
}

/** Returns the approved sessions whose last activity is old enough to flag, most idle first. */
export function findIdleTabs(
  sessions: IdleSessionInput[],
  activity: TabActivityInput[],
  nowMs: number,
  thresholds?: IdleThresholds,
): IdleTab[] {
  const lastBySession = new Map<string, number>();
  for (const row of activity) {
    if (!row.sessionId) continue;
    const t = new Date(row.at).getTime();
    if (t > (lastBySession.get(row.sessionId) ?? -Infinity)) lastBySession.set(row.sessionId, t);
  }

  const idle: IdleTab[] = [];
  for (const session of sessions) {
    if (!IDLE_ELIGIBLE_STATUSES.has(session.status)) continue;
    // A session with no activity yet is measured from when it opened.
    const lastActivityAt = Math.max(
      lastBySession.get(session.id) ?? -Infinity,
      new Date(session.createdAt).getTime(),
    );
    const idleMinutes = (nowMs - lastActivityAt) / 60_000;
    const severity = idleSeverity(idleMinutes, thresholds);
    if (!severity) continue;
    idle.push({ sessionId: session.id, severity, idleMinutes, lastActivityAt });
  }
  return idle.sort((a, b) => b.idleMinutes - a.idleMinutes);
}
