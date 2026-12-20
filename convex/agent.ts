import { viewportValidator } from "./schema";
import { visualDiagram } from "@/lib/archFlowDocument";
import { v } from "convex/values";
import { mutation, query, MutationCtx } from "./_generated/server";
import { Id } from "./_generated/dataModel";
import { getSchemaType } from "../lib/schemaClassifier";
import {
  requireAuthenticatedUser,
  requireProjectOwner,
} from "./authGuards";

async function resolveMaxProjectQuota(
  ctx: { db: MutationCtx["db"] },
  user: { subscription?: string; subscriptionPlanId?: string; subscriptionExpiresAt?: number }
): Promise<{ maxQuota: number; planName: string }> {
  const isSubActive =
    user.subscriptionExpiresAt === undefined ||
    user.subscriptionExpiresAt > Date.now();
  const sub = isSubActive ? (user.subscription || "free").toLowerCase().trim() : "free";

  let maxQuota = 1;
  let planName = "Free";

  if (user.subscriptionPlanId) {
    try {
      const dbPlan = await ctx.db.get(user.subscriptionPlanId as Id<"PlanTable">);
      if (dbPlan && typeof dbPlan.projectQuota === "number" && dbPlan.projectQuota > 0) {
        maxQuota = dbPlan.projectQuota;
        planName = dbPlan.name || planName;
        return { maxQuota, planName };
      }
    } catch {
      // not a valid direct ID or deleted
    }
  }

  if (sub !== "free") {
    const planByCode = await ctx.db
      .query("PlanTable")
      .withIndex("by_planCode", (q) => q.eq("planCode", sub))
      .filter((q) => q.eq(q.field("isActive"), true))
      .first();

    if (planByCode && typeof planByCode.projectQuota === "number" && planByCode.projectQuota > 0) {
      maxQuota = planByCode.projectQuota;
      planName = planByCode.name || planName;
      return { maxQuota, planName };
    }

    if (sub === "ai" || sub === "ai_unlimited" || sub.includes("ai")) {
      maxQuota = 25;
      planName = "AI Architect";
    } else if (sub === "pro" || sub === "active" || sub.includes("pro")) {
      maxQuota = 15;
      planName = "Pro Architect";
    }
  }

  return { maxQuota, planName };
}

export const CreateAgent = mutation({
  args: {
    name: v.string(),
    agentId: v.string(),
    userId: v.id("UserTable"),
    schemaType: v.optional(v.string()),
    nodes: v.optional(v.any()),
    edges: v.optional(v.any()),
  },
  handler: async (ctx, args) => {
    // 1. Verify caller identity & ownership
    const { user } = await requireAuthenticatedUser(ctx, args.userId);

    // 2. Enforce Subscription Project Quota
    const { maxQuota, planName } = await resolveMaxProjectQuota(ctx, user);

    const existingAgents = await ctx.db
      .query("AgentTable")
      .withIndex("by_userId", (q) => q.eq("userId", args.userId))
      .collect();

    if (existingAgents.length >= maxQuota) {
      throw new Error(
        `Project limit reached (${existingAgents.length}/${maxQuota}) for your ${planName} plan. Please upgrade to unlock more database project slots.`
      );
    }

    const chosenType = args.schemaType ?? "sql";
    const now = Date.now();
    const results = await ctx.db.insert("AgentTable", {
      name: args.name,
      agentId: args.agentId,
      schemaType: chosenType,
      config: { schemaType: chosenType },
      published: false,
      userId: args.userId,
      nodes: args.nodes ?? [],
      edges: args.edges ?? [],
      version: 1,
      updatedAt: now,
    });
    return results;
  },
});

export const GetUserAgents = query({
  args: {
    userId: v.id("UserTable"),
  },
  handler: async (ctx, args) => {
    await requireAuthenticatedUser(ctx, args.userId);
    const results = await ctx.db
      .query("AgentTable")
      .withIndex("by_userId", (q) => q.eq("userId", args.userId))
      .order("desc")
      .collect();
    return results;
  },
});

export const GetUserAgentsList = query({
  args: {
    userId: v.id("UserTable"),
    includeSchemaStats: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    await requireAuthenticatedUser(ctx, args.userId);
    const results = await ctx.db
      .query("AgentTable")
      .withIndex("by_userId", (q) => q.eq("userId", args.userId))
      .order("desc")
      .collect();

    return results.map((agent) => ({
      _id: agent._id,
      _creationTime: agent._creationTime,
      agentId: agent.agentId,
      name: agent.name,
      schemaType: args.includeSchemaStats ? getSchemaType(agent) : agent.schemaType,
      published: agent.published,
      userId: agent.userId,
      ...(args.includeSchemaStats && {
        nodeCount: Array.isArray(agent.nodes) ? agent.nodes.length : 0,
        tableCount: Array.isArray(agent.nodes)
          ? agent.nodes.filter((node: { type?: string } | null) =>
              node?.type === "SqlTableNode" || node?.type === "Table" ||
              node?.type === "NosqlCollectionNode" || node?.type === "Collection"
            ).length
          : 0,
        viewCount: Array.isArray(agent.nodes)
          ? agent.nodes.filter((node: { type?: string } | null) =>
              node?.type === "SqlViewNode" || node?.type === "View"
            ).length
          : 0,
        relationCount: Array.isArray(agent.edges) ? agent.edges.length : 0,
      }),
    }));
  },
});

export const GetAgentById = query({
  args: {
    agentId: v.string(),
  },

  handler: async (ctx, args) => {
    const project = await ctx.db
      .query("AgentTable")
      .withIndex("by_agentId", (q) => q.eq("agentId", args.agentId))
      .first();

    if (!project) return null;

    await requireAuthenticatedUser(ctx, project.userId);
    return project;
  },
});

export const GetSharedProject = query({
  args: { agentId: v.string() },
  handler: async (ctx, { agentId }) => {
    const project = await ctx.db
      .query("AgentTable")
      .withIndex("by_agentId", q => q.eq("agentId", agentId))
      .first();
    if (!project?.published) return null;
    return {
      ...visualDiagram(project),
      updatedAt: project.updatedAt ?? project._creationTime,
    };
  },
});

export const UpdateAgentDetail = mutation({
  args: {
    id: v.id("AgentTable"),
    nodes: v.any(),
    edges: v.any(),
    viewport: v.optional(viewportValidator),
    expectedVersion: v.optional(v.number()),
  },

  handler: async (ctx, args) => {
    const { project } = await requireProjectOwner(ctx, args.id);

    const currentVersion = project.version ?? 1;
    if (
      args.expectedVersion !== undefined &&
      args.expectedVersion !== currentVersion
    ) {
      throw new Error(
        `Version conflict: expected v${args.expectedVersion}, but server is at v${currentVersion}.`
      );
    }

    const nextVersion = currentVersion + 1;
    await ctx.db.patch(args.id, {
      edges: args.edges,
      nodes: args.nodes,
      ...(args.viewport && { viewport: args.viewport }),
      version: nextVersion,
      updatedAt: Date.now(),
    });

    return { version: nextVersion };
  },
});

export const UpdateAgentToolConfig = mutation({
  args: {
    id: v.id("AgentTable"),
    agentToolConfig: v.any(),
  },

  handler: async (ctx, args) => {
    await requireProjectOwner(ctx, args.id);
    await ctx.db.patch(args.id, {
      agentToolConfig: args.agentToolConfig,
      updatedAt: Date.now(),
    });
  },
});

export const PublishAgent = mutation({
  args: {
    id: v.id("AgentTable"),
    published: v.boolean(),
    viewport: v.optional(viewportValidator),
  },
  handler: async (ctx, args) => {
    await requireProjectOwner(ctx, args.id);
    await ctx.db.patch(args.id, {
      published: args.published,
      ...(args.viewport && { viewport: args.viewport }),
      updatedAt: Date.now(),
    });
  },
});

export const RenameAgent = mutation({
  args: {
    agentId: v.id("AgentTable"),
    name: v.string(),
  },
  handler: async (ctx, args) => {
    await requireProjectOwner(ctx, args.agentId);
    const trimmed = args.name.trim();
    if (!trimmed) {
      throw new Error("Project name cannot be empty");
    }
    await ctx.db.patch(args.agentId, {
      name: trimmed,
      updatedAt: Date.now(),
    });
  },
});

export const DuplicateAgent = mutation({
  args: {
    agentId: v.id("AgentTable"),
    userId: v.id("UserTable"),
  },
  handler: async (ctx, args) => {
    const { project: existing } = await requireProjectOwner(ctx, args.agentId);
    const { user } = await requireAuthenticatedUser(ctx, args.userId);

    // Enforce Subscription Project Quota on duplicate
    const { maxQuota, planName } = await resolveMaxProjectQuota(ctx, user);

    const existingAgents = await ctx.db
      .query("AgentTable")
      .withIndex("by_userId", (q) => q.eq("userId", args.userId))
      .collect();

    if (existingAgents.length >= maxQuota) {
      throw new Error(
        `Project limit reached (${existingAgents.length}/${maxQuota}) for your ${planName} plan. Please upgrade to unlock more database project slots.`
      );
    }

    const newAgentId = crypto.randomUUID();
    const now = Date.now();
    return await ctx.db.insert("AgentTable", {
      name: `${existing.name} (Copy)`,
      agentId: newAgentId,
      schemaType: existing.schemaType ?? existing.config?.schemaType ?? "sql",
      config: existing.config ?? { schemaType: existing.schemaType ?? "sql" },
      published: false,
      userId: args.userId,
      nodes: existing.nodes ?? [],
      edges: existing.edges ?? [],
      agentToolConfig: existing.agentToolConfig,
      version: 1,
      updatedAt: now,
    });
  },
});

export const DeleteAgent = mutation({
  args: {
    agentId: v.id("AgentTable"),
  },

  handler: async (ctx, args) => {
    await requireProjectOwner(ctx, args.agentId);

    // Delete all associated chat records for this agent to prevent orphaned rows
    const chatMessages = await ctx.db
      .query("ChatTable")
      .withIndex("by_agentId", (q) => q.eq("agentId", args.agentId))
      .collect();

    for (const msg of chatMessages) {
      await ctx.db.delete(msg._id);
    }

    // Delete associated schema snapshots
    const snapshots = await ctx.db
      .query("SchemaSnapshots")
      .withIndex("by_agentId", (q) => q.eq("agentId", args.agentId))
      .collect();

    for (const snap of snapshots) {
      await ctx.db.delete(snap._id);
    }

    await ctx.db.delete(args.agentId);
  },
});
