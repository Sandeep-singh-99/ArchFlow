/**
 * ArchFlow Plan & Feature Access Control
 *
 * Defines the canonical 7 features, subscription tiers, project quotas,
 * and unified permission checkers used across client components and server routes.
 */

import React from "react";
import { toast } from "sonner";
import { LockedFeatureToast } from "@/components/plans/LockedFeatureToast";

export type PlanCode = "free" | "pro" | "ai";

export type FeatureKey =
  | "visual_canvas"
  | "export_ddl"
  | "domain_grouping"
  | "cascade_simulator"
  | "mermaid_tools"
  | "share_project"
  | "schema_health"
  | "schema_diff"
  | "sql_prisma_import"
  | "live_db_sync"
  | "ai_copilot"
  | "ai_agent_chat";

export interface FeatureMeta {
  key: FeatureKey;
  label: string;
  description: string;
  requiredPlan: "free" | "pro" | "ai";
  badge?: "PRO" | "AI";
  shortName: string;
}

export const CANONICAL_FEATURES: Record<FeatureKey, FeatureMeta> = {
  visual_canvas: {
    key: "visual_canvas",
    label: "React Flow Visual Canvas",
    shortName: "Visual Canvas",
    description: "Design interactive relational and document database schema models.",
    requiredPlan: "free",
  },
  export_ddl: {
    key: "export_ddl",
    label: "Export SQL & NoSQL DDL",
    shortName: "Export DDL",
    description: "Export PostgreSQL, MySQL, SQLite, Prisma, and MongoDB schema definitions.",
    requiredPlan: "free",
  },
  domain_grouping: {
    key: "domain_grouping",
    label: "Multi-Domain Grouping",
    shortName: "Domain Grouping",
    description: "Organize large schemas into bounded domain containers (Auth, Billing, Catalog).",
    requiredPlan: "pro",
    badge: "PRO",
  },
  cascade_simulator: {
    key: "cascade_simulator",
    label: "CASCADE Drop Simulator",
    shortName: "CASCADE Simulator",
    description: "Simulate foreign-key cascade drops, verify referential integrity, and inspect dependent views.",
    requiredPlan: "pro",
    badge: "PRO",
  },
  mermaid_tools: {
    key: "mermaid_tools",
    label: "Import & Export Mermaid",
    shortName: "Mermaid ER",
    description: "Bi-directional Mermaid ER diagram import and live syntax export.",
    requiredPlan: "pro",
    badge: "PRO",
  },
  share_project: {
    key: "share_project",
    label: "Share Architecture Preview",
    shortName: "Share Architecture",
    description: "Generate public read-only preview links to share architecture schemas with your team.",
    requiredPlan: "pro",
    badge: "PRO",
  },
  schema_health: {
    key: "schema_health",
    label: "Schema Health & Live Linter",
    shortName: "Schema Health",
    description: "Detect missing PKs, broken edge handles, duplicate names, and unindexed foreign keys.",
    requiredPlan: "pro",
    badge: "PRO",
  },
  schema_diff: {
    key: "schema_diff",
    label: "Schema Diff & SQL Migration Generator",
    shortName: "Schema Diff",
    description: "Compare live canvas against snapshots and generate SQL migration scripts.",
    requiredPlan: "pro",
    badge: "PRO",
  },
  sql_prisma_import: {
    key: "sql_prisma_import",
    label: "Import SQL DDL & Prisma Schemas",
    shortName: "Import SQL / Prisma",
    description: "Paste CREATE TABLE SQL or schema.prisma models to auto-generate visual tables and edges.",
    requiredPlan: "pro",
    badge: "PRO",
  },
  live_db_sync: {
    key: "live_db_sync",
    label: "Connect Live DB (Neon & MongoDB)",
    shortName: "Live DB Sync",
    description: "Introspect live Neon PostgreSQL and MongoDB databases to visualize tables, collections, enums, and relationships.",
    requiredPlan: "pro",
    badge: "PRO",
  },
  ai_copilot: {
    key: "ai_copilot",
    label: "AI Prompt-to-Schema Copilot",
    shortName: "AI Copilot",
    description: "Generate production database schemas from natural language prompts using Gemini.",
    requiredPlan: "ai",
    badge: "AI",
  },
  ai_agent_chat: {
    key: "ai_agent_chat",
    label: "AI Agent Chat & Tool Execution",
    shortName: "AI Agent Chat",
    description: "Interactive AI agent copilot that dynamically creates and links canvas nodes in real-time.",
    requiredPlan: "ai",
    badge: "AI",
  },
};

export const PLAN_PROJECT_QUOTAS: Record<PlanCode, number> = {
  free: 1,
  pro: 15,
  ai: 9999,
};

export const PLAN_NAMES: Record<PlanCode, string> = {
  free: "Hobbyist Free",
  pro: "Pro Architect",
  ai: "AI Architect Pro",
};

/**
 * Resolves the user's active plan code from their Convex user details and Clerk session.
 * Handles subscription expiry timestamp check.
 */
export function getUserPlanCode(
  userDetails: {
    subscription?: string | null;
    subscriptionExpiresAt?: number | null;
    [key: string]: unknown;
  } | null | undefined,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  clerkHas?: ((params: any) => boolean) | null
): PlanCode {
  // 1. Check Clerk session plan claims if available
  if (clerkHas) {
    if (
      clerkHas({ plan: "ai_architect_pro" }) ||
      clerkHas({ plan: "ai_unlimited_plan" }) ||
      clerkHas({ plan: "unlimited_plan" })
    ) {
      return "ai";
    }
    if (
      clerkHas({ plan: "pro_architect" }) ||
      clerkHas({ plan: "pro_plan" })
    ) {
      return "pro";
    }
  }

  if (!userDetails) return "free";

  // 2. Check if subscription timestamp is expired
  if (
    userDetails.subscriptionExpiresAt &&
    typeof userDetails.subscriptionExpiresAt === "number" &&
    userDetails.subscriptionExpiresAt < Date.now()
  ) {
    return "free";
  }

  // 3. Check Convex subscription field
  const sub = String(userDetails.subscription || "").toLowerCase().trim();
  if (sub === "ai" || sub === "ai_unlimited" || sub.includes("ai")) {
    return "ai";
  }
  if (sub === "pro" || sub === "active" || sub.includes("pro")) {
    return "pro";
  }

  return "free";
}

/**
 * Matches a free-text plan feature entry from PlanTable against a canonical feature label.
 */
export function matchPlanFeature(feature: string, targetLabel: string): boolean {
  const f = feature.toLowerCase().trim();
  const t = targetLabel.toLowerCase().trim();
  if (!f) return false;
  if (f.includes(t) || t.includes(f.replace(" (full access)", ""))) return true;
  if (
    t.includes("sql") &&
    t.includes("nosql") &&
    (f.includes("postgresql") || f.includes("mysql") || (f.includes("sql") && f.includes("nosql")))
  ) {
    return true;
  }
  if (
    t.includes("mermaid") &&
    (f.includes("mermaid") || f.includes("sqlite"))
  ) {
    return true;
  }
  if (t.includes("share") && f.includes("share")) {
    return true;
  }
  if (t.includes("health") && (f.includes("health") || f.includes("linter"))) {
    return true;
  }
  if (t.includes("diff") && (f.includes("diff") || f.includes("migration"))) {
    return true;
  }
  if (
    t.includes("import sql") &&
    (f.includes("import sql") ||
      (f.includes("sql ddl") && !f.includes("nosql") && !f.includes("export")) ||
      (f.includes("prisma") && !f.includes("mermaid")))
  ) {
    return true;
  }
  if (
    t.includes("live db") &&
    (f.includes("live db") ||
      f.includes("neon") ||
      f.includes("mongodb") ||
      f.includes("live schema sync") ||
      f.includes("collection sync"))
  ) {
    return true;
  }
  if (t.includes("auto-connect") && (f.includes("auto-connect") || f.includes("copilot") || f.includes("cardinality"))) {
    return true;
  }
  return false;
}

/**
 * Checks whether a given plan has access to a specific feature.
 * When activePlanFeatures (from PlanTable) is provided, honors the exact checked features.
 */
export function canAccessFeature(
  featureKey: FeatureKey,
  planCode: PlanCode,
  activePlanFeatures?: string[] | null
): boolean {
  const meta = CANONICAL_FEATURES[featureKey];
  if (Array.isArray(activePlanFeatures) && meta) {
    return activePlanFeatures.some((f) => matchPlanFeature(f, meta.label));
  }
  const req = meta?.requiredPlan || "free";
  if (req === "free") return true;
  if (req === "pro") return planCode === "pro" || planCode === "ai";
  if (req === "ai") return planCode === "ai";
  return false;
}

/**
 * Returns the maximum allowed project quota for a plan code.
 * Optionally resolves dynamically from Convex database active plans or user's active plan ID.
 */
export function getPlanProjectQuota(
  planCode: PlanCode,
  plans?: Array<{ planCode: string; projectQuota?: number; _id?: string }>,
  subscriptionPlanId?: string
): number {
  if (subscriptionPlanId && plans) {
    const matchedById = plans.find((p) => String(p._id) === String(subscriptionPlanId));
    if (matchedById && typeof matchedById.projectQuota === "number" && matchedById.projectQuota > 0) {
      return matchedById.projectQuota;
    }
  }

  if (plans) {
    const normalized = planCode.toLowerCase().trim();
    const matched = plans.find((p) => {
      const code = p.planCode.toLowerCase().trim();
      return (
        code === normalized ||
        (normalized === "ai" && code.includes("ai")) ||
        (normalized === "pro" && code.includes("pro"))
      );
    });
    if (matched && typeof matched.projectQuota === "number" && matched.projectQuota > 0) {
      return matched.projectQuota;
    }
  }

  return PLAN_PROJECT_QUOTAS[planCode] ?? 1;
}

/**
 * Returns human-readable feature metadata.
 */
export function getFeatureMeta(featureKey: FeatureKey): FeatureMeta {
  return CANONICAL_FEATURES[featureKey] || {
    key: featureKey,
    label: featureKey,
    shortName: featureKey,
    description: "",
    requiredPlan: "pro",
  };
}

/**
 * Displays a styled minimal toast notification whenever a user tries to access a feature
 * that is not included in their active subscription plan.
 */
export function notifyFeatureLocked(
  featureKey: FeatureKey,
  currentPlan?: PlanCode
) {
  const toastId = `locked-${featureKey}`;

  toast.custom(
    (id) => (
      <LockedFeatureToast
        id={id}
        featureKey={featureKey}
        currentPlan={currentPlan}
      />
    ),
    {
      id: toastId,
      duration: 4000,
      position: "bottom-right",
    }
  );
}
