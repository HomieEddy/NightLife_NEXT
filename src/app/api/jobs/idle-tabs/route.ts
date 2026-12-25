import { NextResponse, type NextRequest } from "next/server";
import { isDemoMode } from "@/features/shared/app-mode";

function demoHandler() {
  return NextResponse.json(
    { error: "Cron jobs are disabled in demo mode" },
    { status: 404 },
  );
}

/** Scheduled every few minutes (CRON_SECRET bearer, like /api/jobs/data-retention). */
async function livePOST(request: NextRequest) {
  const { verifyBearerToken } = await import("@/features/shared/job-claim");
  if (!verifyBearerToken(request.headers.get("authorization"), process.env.CRON_SECRET)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { getClientIp, checkRateLimit } = await import("@/features/shared/rate-limit");
  const { apiRateLimitError } = await import("@/features/shared/api-error");
  const rl = checkRateLimit(`jobs:idle-tabs:ip:${getClientIp(request)}`, {
    maxTokens: 5,
    refillRate: 5,
    windowMs: 60_000,
  });
  if (!rl.allowed) return apiRateLimitError(rl.retryAfterMs);

  const { getRawPrisma } = await import("@/features/shared/db");
  const { sendIdleTabAlerts } = await import("@/features/tab/idle-alerts");
  const { logger } = await import("@/features/shared/logger");

  const prisma = getRawPrisma();
  const tenants = await prisma.tenant.findMany({ select: { id: true } });
  const totals = { tenants: tenants.length, idle: 0, delivered: 0, errors: 0 };

  for (const tenant of tenants) {
    try {
      const result = await sendIdleTabAlerts(prisma, tenant.id);
      totals.idle += result.idle;
      totals.delivered += result.delivered;
    } catch (err) {
      totals.errors++;
      logger.error("[jobs/idle-tabs] tenant failed", { tenantId: tenant.id, error: String(err) });
    }
  }

  return NextResponse.json(totals);
}

export const POST = isDemoMode() ? demoHandler : livePOST;
