import { v } from "convex/values";
import { mutation, query } from "./_generated/server";
import { verifyAdmin } from "./adminAuth";
import { getActiveSubscription } from "../lib/subscription";

// =========================================================================
// Overview & Platform Metrics
// =========================================================================

export const GetAdminOverviewMetrics = query({
  args: {},
  handler: async (ctx) => {
    const users = await ctx.db.query("UserTable").collect();
    // Map immediately to lightweight metadata without graph payloads to minimize memory consumption
    const rawAgents = await ctx.db.query("AgentTable").collect();
    const agents = rawAgents.map((a) => ({
      _id: a._id,
      name: a.name,
      schemaType: a.schemaType || "sql",
      tableCount: Array.isArray(a.nodes) ? a.nodes.length : 0,
      published: a.published,
    }));
    const feedbacks = await ctx.db.query("FeedbackTable").collect();

    // 1. User Stats
    const totalUsers = users.length;
    const adminCount = users.filter((u) => u.role === "admin").length;
    const userCount = totalUsers - adminCount;

    // 2. Subscription & Earnings Stats
    let proCount = 0;
    let aiCount = 0;
    let freeCount = 0;

    users.forEach((u) => {
      const sub = getActiveSubscription(u);
      if (sub === "ai") {
        aiCount++;
      } else if (sub === "pro") {
        proCount++;
      } else {
        freeCount++;
      }
    });

    const paidUsers = proCount + aiCount;
    const conversionRate = totalUsers > 0 ? ((paidUsers / totalUsers) * 100).toFixed(1) : "0.0";

    // Calculate revenue from actual records in PaymentTable where status === "success"
    const successfulPayments = await ctx.db
      .query("PaymentTable")
      .withIndex("by_status", (q) => q.eq("status", "success"))
      .collect();

    let proRevenue = 0;
    let aiRevenue = 0;
    let otherRevenue = 0;
    let totalCollected = 0;

    if (successfulPayments.length > 0) {
      successfulPayments.forEach((p) => {
        totalCollected += p.amount;
        const monthly = p.billingCycle === "yearly" ? p.amount / 12 : p.amount;
        const tier = getActiveSubscription({ subscription: p.planCode });
        if (tier === "ai") {
          aiRevenue += monthly;
        } else if (tier === "pro") {
          proRevenue += monthly;
        } else {
          otherRevenue += monthly;
        }
      });
    } else if (paidUsers > 0) {
      // Fallback: Use live PlanTable prices if no payment records exist yet
      const plans = await ctx.db.query("PlanTable").collect();
      const proPlan = plans.find((pl) => getActiveSubscription({ subscription: pl.planCode }) === "pro");
      const aiPlan = plans.find((pl) => getActiveSubscription({ subscription: pl.planCode }) === "ai");
      const proPrice = proPlan?.monthlyPrice ?? 1499;
      const aiPrice = aiPlan?.monthlyPrice ?? 3999;
      proRevenue = proCount * proPrice;
      aiRevenue = aiCount * aiPrice;
    }

    const mrr = Math.round(proRevenue + aiRevenue + otherRevenue);
    const arr = Math.round(mrr * 12);

    // 3. Schema Stats
    const totalSchemas = agents.length;
    const sqlSchemas = agents.filter((a) => a.schemaType !== "nosql").length;
    const nosqlSchemas = agents.filter((a) => a.schemaType === "nosql").length;

    // 4. Feedback Stats
    const totalFeedback = feedbacks.length;
    const newFeedbackCount = feedbacks.filter((f) => f.status === "new").length;
    const inReviewFeedbackCount = feedbacks.filter((f) => f.status === "in_review").length;
    const resolvedFeedbackCount = feedbacks.filter((f) => f.status === "resolved").length;

    const avgRating =
      totalFeedback > 0
        ? (feedbacks.reduce((acc, f) => acc + (f.rating || 5), 0) / totalFeedback).toFixed(1)
        : "5.0";

    // 5. Recent 5 Users & Recent 5 Schemas
    const recentUsers = [...users]
      .reverse()
      .slice(0, 5)
      .map((u) => ({
        id: u._id,
        name: u.name,
        email: u.email,
        imageUrl: u.imageUrl,
        role: u.role || "user",
        subscription: u.subscription || "free",
        token: u.token,
      }));

    const recentSchemas = [...agents]
      .reverse()
      .slice(0, 5)
      .map((a) => ({
        id: a._id,
        name: a.name,
        schemaType: a.schemaType || "sql",
        tableCount: a.tableCount,
        published: a.published,
      }));

    return {
      users: {
        total: totalUsers,
        adminCount,
        userCount,
        freeCount,
        proCount,
        aiCount,
        paidCount: paidUsers,
        conversionRate,
      },
      earnings: {
        mrr,
        arr,
        totalCollected: Math.round(totalCollected),
        proRevenue: Math.round(proRevenue),
        aiRevenue: Math.round(aiRevenue),
        otherRevenue: Math.round(otherRevenue),
      },
      schemas: {
        total: totalSchemas,
        sql: sqlSchemas,
        nosql: nosqlSchemas,
      },
      feedback: {
        total: totalFeedback,
        newCount: newFeedbackCount,
        inReviewCount: inReviewFeedbackCount,
        resolvedCount: resolvedFeedbackCount,
        avgRating,
      },
      recentUsers,
      recentSchemas,
    };
  },
});

// =========================================================================
// User Management
// =========================================================================

export const GetAllUsers = query({
  args: {},
  handler: async (ctx) => {
    const users = await ctx.db.query("UserTable").collect();
    // Only map userId references, releasing heavy node/edge graphs from memory immediately
    const agentRecords = (await ctx.db.query("AgentTable").collect()).map((a) => ({
      userId: a.userId ? String(a.userId) : null,
    }));

    // Group agents by userId
    const agentCountByUser = new Map<string, number>();
    agentRecords.forEach((a) => {
      if (a.userId) {
        agentCountByUser.set(a.userId, (agentCountByUser.get(a.userId) || 0) + 1);
      }
    });

    return users.map((u) => {
      const activePlan = getActiveSubscription(u);
      let plan = "Free Tier";
      if (activePlan === "ai") plan = "AI Architect Pro";
      else if (activePlan === "pro") plan = "Pro Architect";

      return {
        _id: u._id,
        name: u.name,
        email: u.email,
        imageUrl: u.imageUrl,
        role: u.role || "user",
        subscription: u.subscription || "free",
        activePlan,
        planLabel: plan,
        token: u.token,
        schemaCount: agentCountByUser.get(String(u._id)) || 0,
        _creationTime: u._creationTime,
      };
    });
  },
});

export const UpdateUserRole = mutation({
  args: {
    userId: v.id("UserTable"),
    role: v.string(), // "admin" | "user"
    adminUserId: v.optional(v.id("UserTable")),
  },
  handler: async (ctx, args) => {
    await verifyAdmin(ctx, args.adminUserId);

    const user = await ctx.db.get(args.userId);
    if (!user) {
      throw new Error("User not found");
    }

    await ctx.db.patch(args.userId, {
      role: args.role,
    });

    return { success: true, userId: args.userId, role: args.role };
  },
});

export const AdjustUserTokens = mutation({
  args: {
    userId: v.id("UserTable"),
    tokens: v.number(),
    adminUserId: v.optional(v.id("UserTable")),
  },
  handler: async (ctx, args) => {
    await verifyAdmin(ctx, args.adminUserId);

    const user = await ctx.db.get(args.userId);
    if (!user) {
      throw new Error("User not found");
    }

    await ctx.db.patch(args.userId, {
      token: args.tokens,
    });

    return { success: true, tokens: args.tokens };
  },
});

// =========================================================================
// Platform Analytics
// =========================================================================

export const GetPlatformAnalytics = query({
  args: {},
  handler: async (ctx) => {
    const users = await ctx.db.query("UserTable").collect();
    const rawAgents = await ctx.db.query("AgentTable").collect();
    const feedbacks = await ctx.db.query("FeedbackTable").collect();

    // Analyze nodes and edge density without retaining graphs in memory
    let totalNodes = 0;
    let totalEdges = 0;
    let totalSqlTables = 0;
    let totalNoSqlCollections = 0;

    for (const a of rawAgents) {
      const nodes = Array.isArray(a.nodes) ? a.nodes : [];
      const edges = Array.isArray(a.edges) ? a.edges : [];
      totalNodes += nodes.length;
      totalEdges += edges.length;

      for (const n of nodes) {
        if (n?.type === "SqlTableNode" || n?.type === "Table") totalSqlTables++;
        if (n?.type === "NosqlCollectionNode" || n?.type === "Collection") totalNoSqlCollections++;
      }
    }

    const avgNodesPerSchema = rawAgents.length > 0 ? (totalNodes / rawAgents.length).toFixed(1) : "0";
    const avgEdgesPerSchema = rawAgents.length > 0 ? (totalEdges / rawAgents.length).toFixed(1) : "0";

    return {
      totalUsers: users.length,
      totalSchemas: rawAgents.length,
      sqlSchemas: rawAgents.filter((a) => a.schemaType !== "nosql").length,
      nosqlSchemas: rawAgents.filter((a) => a.schemaType === "nosql").length,
      totalNodes,
      totalEdges,
      totalSqlTables,
      totalNoSqlCollections,
      avgNodesPerSchema,
      avgEdgesPerSchema,
      totalFeedbacks: feedbacks.length,
    };
  },
});

// =========================================================================
// User Feedback Loop
// =========================================================================

export const SubmitFeedback = mutation({
  args: {
    userId: v.optional(v.id("UserTable")),
    userEmail: v.string(),
    userName: v.string(),
    userTier: v.string(), // "free" | "pro" | "ai"
    type: v.string(), // "bug" | "feature_request" | "ui_ux" | "performance" | "general" | "praise"
    rating: v.number(), // 1 to 5
    title: v.optional(v.string()),
    message: v.string(),
  },
  handler: async (ctx, args) => {
    const feedbackId = await ctx.db.insert("FeedbackTable", {
      userId: args.userId,
      userEmail: args.userEmail,
      userName: args.userName,
      userTier: args.userTier,
      type: args.type,
      rating: args.rating,
      title: args.title || "",
      message: args.message,
      status: "new",
      createdAt: Date.now(),
    });

    return { success: true, feedbackId };
  },
});

export const GetAllFeedback = query({
  args: {
    statusFilter: v.optional(v.string()),
    typeFilter: v.optional(v.string()),
    tierFilter: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const hasStatus = !!args.statusFilter && args.statusFilter !== "all";
    const hasType = !!args.typeFilter && args.typeFilter !== "all";
    const hasTier = !!args.tierFilter && args.tierFilter !== "all";

    let list;
    if (hasStatus) {
      list = await ctx.db
        .query("FeedbackTable")
        .withIndex("by_status", (q) => q.eq("status", args.statusFilter!))
        .collect();
    } else if (hasType) {
      list = await ctx.db
        .query("FeedbackTable")
        .withIndex("by_type", (q) => q.eq("type", args.typeFilter!))
        .collect();
    } else if (hasTier) {
      list = await ctx.db
        .query("FeedbackTable")
        .withIndex("by_userTier", (q) => q.eq("userTier", args.tierFilter!))
        .collect();
    } else {
      list = await ctx.db
        .query("FeedbackTable")
        .withIndex("by_createdAt")
        .order("desc")
        .collect();
    }

    // Sort descending by created time
    list.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));

    if (hasStatus) {
      list = list.filter((f) => f.status === args.statusFilter);
    }

    if (hasType) {
      list = list.filter((f) => f.type === args.typeFilter);
    }

    if (hasTier) {
      list = list.filter((f) => f.userTier === args.tierFilter);
    }

    return list;
  },
});

export const UpdateFeedbackStatus = mutation({
  args: {
    feedbackId: v.id("FeedbackTable"),
    status: v.string(), // "new" | "in_review" | "resolved" | "archived"
    adminUserId: v.optional(v.id("UserTable")),
  },
  handler: async (ctx, args) => {
    await verifyAdmin(ctx, args.adminUserId);
    await ctx.db.patch(args.feedbackId, {
      status: args.status,
    });
    return { success: true, feedbackId: args.feedbackId, status: args.status };
  },
});

export const DeleteFeedback = mutation({
  args: {
    feedbackId: v.id("FeedbackTable"),
    adminUserId: v.optional(v.id("UserTable")),
  },
  handler: async (ctx, args) => {
    await verifyAdmin(ctx, args.adminUserId);
    await ctx.db.delete(args.feedbackId);
    return { success: true };
  },
});

// =========================================================================
// Read-Only Project Directory (Admin View Only)
// =========================================================================

export const GetAllProjects = query({
  args: {
    adminUserId: v.optional(v.id("UserTable")),
  },
  handler: async (ctx, args) => {
    await verifyAdmin(ctx, args.adminUserId);

    const [users, agents] = await Promise.all([
      ctx.db.query("UserTable").collect(),
      ctx.db.query("AgentTable").collect(),
    ]);

    const userMap = new Map(users.map((u) => [String(u._id), u]));

    return agents
      .map((a) => {
        const owner = userMap.get(String(a.userId));
        return {
          _id: a._id,
          agentId: a.agentId,
          name: a.name,
          schemaType: a.schemaType || "sql",
          published: a.published,
          nodeCount: Array.isArray(a.nodes) ? a.nodes.length : 0,
          edgeCount: Array.isArray(a.edges) ? a.edges.length : 0,
          updatedAt: a.updatedAt ?? a._creationTime,
          owner: {
            name: owner?.name || "Unknown User",
            email: owner?.email || "",
            imageUrl: owner?.imageUrl || "",
          },
        };
      })
      .sort((a, b) => b.updatedAt - a.updatedAt);
  },
});

export const GetProjectByIdForAdmin = query({
  args: {
    agentId: v.string(),
    adminUserId: v.optional(v.id("UserTable")),
  },
  handler: async (ctx, args) => {
    await verifyAdmin(ctx, args.adminUserId);

    const project = await ctx.db
      .query("AgentTable")
      .withIndex("by_agentId", (q) => q.eq("agentId", args.agentId))
      .first();

    if (!project) return null;

    const owner = await ctx.db.get(project.userId);

    return {
      _id: project._id,
      agentId: project.agentId,
      name: project.name,
      schemaType: project.schemaType || "sql",
      published: project.published,
      nodes: project.nodes ?? [],
      edges: project.edges ?? [],
      viewport: project.viewport,
      updatedAt: project.updatedAt ?? project._creationTime,
      owner: {
        name: owner?.name || "Unknown User",
        email: owner?.email || "",
        imageUrl: owner?.imageUrl || "",
      },
    };
  },
});
