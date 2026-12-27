import { v } from "convex/values";
import { mutation, query } from "./_generated/server";
import { verifyAdmin } from "./adminAuth";
import { getActiveSubscription } from "../lib/subscription";

export const CreateNewUser = mutation({
  args: {
    name: v.string(),
    email: v.string(),
    imageUrl: v.string(),
  },
  handler: async (ctx, args) => {
    const user = await ctx.db
      .query("UserTable")
      .withIndex("by_email", (q) => q.eq("email", args.email))
      .first();

    if (!user) {
      const userData = {
        name: args.name,
        email: args.email,
        imageUrl: args.imageUrl,
        token: 5000,
        role: "user", // Default role set to "user"
      };

      const id = await ctx.db.insert("UserTable", userData);
      return { _id: id, ...userData };
    }

    // Backfill legacy users missing role field to default "user"
    if (!user.role) {
      await ctx.db.patch(user._id, { role: "user" });
      return { ...user, role: "user" };
    }

    return user;
  },
});

export const GetUserByEmail = query({
  args: {
    email: v.string(),
  },
  handler: async (ctx, args) => {
    return await ctx.db
      .query("UserTable")
      .withIndex("by_email", (q) => q.eq("email", args.email))
      .first();
  },
});

export const SetUserRole = mutation({
  args: {
    email: v.string(),
    role: v.string(),
    adminUserId: v.optional(v.id("UserTable")),
  },
  handler: async (ctx, args) => {
    // Enforce administrator role check
    await verifyAdmin(ctx, args.adminUserId);

    const user = await ctx.db
      .query("UserTable")
      .withIndex("by_email", (q) => q.eq("email", args.email))
      .first();

    if (user) {
      await ctx.db.patch(user._id, { role: args.role });
      return { success: true, role: args.role };
    }
    return { success: false, message: "User not found" };
  },
});

export const UpdateUserSubscription = mutation({
  args: {
    email: v.string(),
    subscription: v.string(),
  },
  handler: async (ctx, args) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) {
      throw new Error("Unauthorized: Identity verification required");
    }

    // Restrict manual subscription updates to admin accounts only
    const caller = await ctx.db
      .query("UserTable")
      .withIndex("by_email", (q) => q.eq("email", identity.email || ""))
      .first();

    if (!caller || caller.role !== "admin") {
      throw new Error("Forbidden: Administrator privileges required to manually set user subscription");
    }

    const users = await ctx.db
      .query("UserTable")
      .withIndex("by_email", (q) => q.eq("email", args.email))
      .collect();

    if (users && users.length > 0) {
      await ctx.db.patch(users[0]._id, {
        subscription: args.subscription,
        token: args.subscription === "ai" ? 999999 : args.subscription === "pro" ? 50000 : 5000,
      });
      return { success: true };
    }
    return { success: false };
  },
});

export const ConsumeAiTokens = mutation({
  args: {
    email: v.string(),
    cost: v.number(),
    serverSecret: v.string(),
    requireAiPlan: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const validSecrets = [
      process.env.CONVEX_SERVER_SECRET,
      process.env.RAZORPAY_KEY_SECRET,
      process.env.RAZORPAY_WEBHOOK_SECRET,
    ].filter(Boolean) as string[];

    if (validSecrets.length === 0 || !validSecrets.includes(args.serverSecret)) {
      throw new Error("Unauthorized: Server authorization required for AI token deduction.");
    }

    const user = await ctx.db
      .query("UserTable")
      .withIndex("by_email", (q) => q.eq("email", args.email))
      .first();

    if (!user) {
      return { allowed: false as const, status: 404, reason: "User account not found." };
    }

    let activePlan = getActiveSubscription(user);
    if (args.requireAiPlan !== false && activePlan !== "ai" && activePlan !== "free") {
      const planId = user.subscriptionPlanId
        ? ctx.db.normalizeId("PlanTable", user.subscriptionPlanId)
        : null;
      const plan =
        (planId ? await ctx.db.get(planId) : null) ??
        (user.subscription
          ? await ctx.db
              .query("PlanTable")
              .withIndex("by_planCode", (q) => q.eq("planCode", user.subscription!))
              .first()
          : null);
      if (
        plan?.features.some((f) => {
          const lower = f.toLowerCase();
          return (
            lower.includes("auto-connect") ||
            lower.includes("copilot") ||
            lower.includes("cardinality")
          );
        })
      ) {
        activePlan = "ai";
      }
    }

    if (args.requireAiPlan !== false && activePlan !== "ai") {
      return {
        allowed: false as const,
        status: 403,
        reason: `AI Copilot requires an active AI Architect Pro plan. (active plan: ${activePlan}, saved subscription: ${user.subscription || "none"})`,
      };
    }

    const cost = Math.max(0, Math.floor(args.cost));
    if (user.token < cost) {
      return {
        allowed: false as const,
        status: 402,
        reason: `Insufficient AI tokens (${user.token} remaining, ${cost} required).`,
      };
    }

    const remainingTokens = user.token - cost;
    await ctx.db.patch(user._id, { token: remainingTokens });

    return {
      allowed: true as const,
      status: 200,
      remainingTokens,
      plan: activePlan,
    };
  },
});
