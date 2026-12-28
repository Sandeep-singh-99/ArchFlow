/**
 * Server-side PRO/AI entitlement guard for `live_db_sync` API routes.
 */

import { auth, currentUser } from "@clerk/nextjs/server";
import { ConvexHttpClient } from "convex/browser";
import { api } from "@/convex/_generated/api";

export type LiveDbAccessResult =
  | { ok: true; userId: string }
  | { ok: false; status: number; error: string };

export async function verifyLiveDbAccess(): Promise<LiveDbAccessResult> {
  const { userId, has } = await auth();
  if (!userId) {
    return { ok: false, status: 401, error: "Unauthorized" };
  }

  // Fast path: Clerk session plan claims
  if (
    has?.({ plan: "ai_architect_pro" }) ||
    has?.({ plan: "ai_unlimited_plan" }) ||
    has?.({ plan: "unlimited_plan" }) ||
    has?.({ plan: "pro_architect" }) ||
    has?.({ plan: "pro_plan" })
  ) {
    return { ok: true, userId };
  }

  const convexUrl = process.env.NEXT_PUBLIC_CONVEX_URL;
  const user = await currentUser();
  const email = user?.primaryEmailAddress?.emailAddress;
  if (!convexUrl || !email) {
    return {
      ok: false,
      status: 403,
      error: "Connect Live DB (Neon & MongoDB) requires a Pro or AI subscription.",
    };
  }

  try {
    const convex = new ConvexHttpClient(convexUrl);
    const userDetails = (await convex.query(api.user.GetUserByEmail, { email })) as {
      subscription?: string | null;
      subscriptionExpiresAt?: number | null;
    } | null;

    if (
      userDetails?.subscriptionExpiresAt &&
      typeof userDetails.subscriptionExpiresAt === "number" &&
      userDetails.subscriptionExpiresAt < Date.now()
    ) {
      return {
        ok: false,
        status: 403,
        error: "Your subscription has expired. Upgrade to Pro to use Live DB Sync.",
      };
    }

    const sub = String(userDetails?.subscription || "").toLowerCase().trim();
    const isPaid =
      sub === "pro" ||
      sub === "active" ||
      sub.includes("pro") ||
      sub === "ai" ||
      sub === "ai_unlimited" ||
      sub.includes("ai");

    if (!isPaid) {
      return {
        ok: false,
        status: 403,
        error: "Connect Live DB (Neon & MongoDB) requires a Pro or AI subscription.",
      };
    }

    return { ok: true, userId };
  } catch {
    return {
      ok: false,
      status: 503,
      error: "Unable to verify subscription status right now.",
    };
  }
}
