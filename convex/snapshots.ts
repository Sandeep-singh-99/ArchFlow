import { v } from "convex/values";
import { mutation, query } from "./_generated/server";
import { requireProjectOwner } from "./authGuards";

const MAX_SNAPSHOTS_PER_PROJECT = 30;

export const SaveSchemaSnapshot = mutation({
  args: {
    agentTableId: v.id("AgentTable"),
    label: v.optional(v.string()),
    nodes: v.any(),
    edges: v.any(),
  },
  handler: async (ctx, args) => {
    const { project, owner } = await requireProjectOwner(ctx, args.agentTableId);
    const nextVersion = (project.version ?? 1) + 1;
    const now = Date.now();

    const snapshotId = await ctx.db.insert("SchemaSnapshots", {
      agentId: args.agentTableId,
      version: nextVersion,
      nodes: args.nodes,
      edges: args.edges,
      label: args.label?.trim() || `Snapshot v${nextVersion}`,
      createdBy: owner._id,
      createdAt: now,
    });

    await ctx.db.patch(args.agentTableId, {
      nodes: args.nodes,
      edges: args.edges,
      version: nextVersion,
      updatedAt: now,
    });

    // Prune oldest snapshots beyond retention cap
    const existing = await ctx.db
      .query("SchemaSnapshots")
      .withIndex("by_agentId_version", (q) => q.eq("agentId", args.agentTableId))
      .order("desc")
      .collect();

    if (existing.length > MAX_SNAPSHOTS_PER_PROJECT) {
      for (const stale of existing.slice(MAX_SNAPSHOTS_PER_PROJECT)) {
        await ctx.db.delete(stale._id);
      }
    }

    return { snapshotId, version: nextVersion };
  },
});

export const GetSchemaSnapshots = query({
  args: {
    agentTableId: v.id("AgentTable"),
  },
  handler: async (ctx, args) => {
    await requireProjectOwner(ctx, args.agentTableId);
    const snapshots = await ctx.db
      .query("SchemaSnapshots")
      .withIndex("by_agentId_version", (q) => q.eq("agentId", args.agentTableId))
      .order("desc")
      .take(MAX_SNAPSHOTS_PER_PROJECT);

    return snapshots.map((snap) => ({
      _id: snap._id,
      version: snap.version,
      label: snap.label,
      createdAt: snap.createdAt,
      nodeCount: Array.isArray(snap.nodes) ? snap.nodes.length : 0,
      edgeCount: Array.isArray(snap.edges) ? snap.edges.length : 0,
    }));
  },
});

export const RestoreSchemaSnapshot = mutation({
  args: {
    agentTableId: v.id("AgentTable"),
    snapshotId: v.id("SchemaSnapshots"),
  },
  handler: async (ctx, args) => {
    const { project } = await requireProjectOwner(ctx, args.agentTableId);
    const snapshot = await ctx.db.get(args.snapshotId);
    if (!snapshot || snapshot.agentId !== args.agentTableId) {
      throw new Error("Schema snapshot not found for this project.");
    }

    const nextVersion = (project.version ?? 1) + 1;
    await ctx.db.patch(args.agentTableId, {
      nodes: snapshot.nodes,
      edges: snapshot.edges,
      version: nextVersion,
      updatedAt: Date.now(),
    });

    return {
      nodes: snapshot.nodes,
      edges: snapshot.edges,
      version: nextVersion,
    };
  },
});

export const GetSchemaSnapshot = query({
  args: {
    agentTableId: v.id("AgentTable"),
    snapshotId: v.id("SchemaSnapshots"),
  },
  handler: async (ctx, args) => {
    await requireProjectOwner(ctx, args.agentTableId);
    const snapshot = await ctx.db.get(args.snapshotId);
    if (!snapshot || snapshot.agentId !== args.agentTableId) {
      return null;
    }
    return {
      _id: snapshot._id,
      version: snapshot.version,
      label: snapshot.label,
      createdAt: snapshot.createdAt,
      nodes: snapshot.nodes ?? [],
      edges: snapshot.edges ?? [],
    };
  },
});

export const DeleteSchemaSnapshot = mutation({
  args: {
    agentTableId: v.id("AgentTable"),
    snapshotId: v.id("SchemaSnapshots"),
  },
  handler: async (ctx, args) => {
    await requireProjectOwner(ctx, args.agentTableId);
    const snapshot = await ctx.db.get(args.snapshotId);
    if (!snapshot || snapshot.agentId !== args.agentTableId) {
      throw new Error("Schema snapshot not found for this project.");
    }
    await ctx.db.delete(args.snapshotId);
    return { success: true };
  },
});
