import { v } from "convex/values";
import { mutation, query } from "./_generated/server";
import { requireAuthenticatedUser } from "./authGuards";
import { Id } from "./_generated/dataModel";

interface VisitRecord {
  _id?: string;
  agentId: string;
  architectureName: string;
  visitorSessionId: string;
  referrer?: string;
  device?: string;
  browser?: string;
  os?: string;
  durationSeconds: number;
  timestamp: number;
}

// Preview sessions use <persistent browser UUID>_<view UUID> or a legacy millisecond timestamp.
// Keep unrecognized legacy IDs intact and use full sessions for views and duration.
function visitorKey({ visitorSessionId }: VisitRecord): string {
  return visitorSessionId.replace(/_(?:\d{13}|[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12})$/i, "");
}

function deduplicateVisitsList<T extends VisitRecord>(visits: T[]): T[] {
  const seenSessions = new Set<string>();
  const result: T[] = [];

  // Sort ascending by timestamp to keep the earliest record
  const sorted = [...visits].sort((a, b) => a.timestamp - b.timestamp);

  for (const v of sorted) {
    if (seenSessions.has(v.visitorSessionId)) {
      const existing = result.find((r) => r.visitorSessionId === v.visitorSessionId);
      if (existing) {
        existing.durationSeconds = Math.max(existing.durationSeconds, v.durationSeconds);
      }
      continue;
    }

    seenSessions.add(v.visitorSessionId);
    result.push({ ...v });
  }

  return result;
}

export const RecordLinkVisit = mutation({
  args: {
    agentId: v.string(),
    visitorSessionId: v.string(),
    referrer: v.optional(v.string()),
    device: v.optional(v.string()),
    browser: v.optional(v.string()),
    os: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const agent = await ctx.db
      .query("AgentTable")
      .withIndex("by_agentId", (q) => q.eq("agentId", args.agentId))
      .first();

    if (!agent?.published) {
      return null;
    }

    // 1. Deduplicate identical visitorSessionId for this agent
    const existingBySession = await ctx.db
      .query("LinkAnalyticsTable")
      .withIndex("by_visitorSessionId", (q) =>
        q.eq("visitorSessionId", args.visitorSessionId)
      )
      .collect();

    if (existingBySession.length > 0) {
      // If duplicates already exist, delete extra rows and return the first
      if (existingBySession.length > 1) {
        for (let i = 1; i < existingBySession.length; i++) {
          await ctx.db.delete(existingBySession[i]._id);
        }
      }
      return existingBySession[0]._id;
    }

    // Use only the authenticated account for this open, never a browser ID
    // or a client-supplied profile. Guests still get a normal visit record.
    const identity = await ctx.auth.getUserIdentity();
    const email = identity?.emailVerified === true ? identity.email : undefined;
    const visitor = email
      ? await ctx.db.query("UserTable").withIndex("by_email", q => q.eq("email", email)).first()
      : null;

    const cleanReferrer = (args.referrer && args.referrer.trim()) || "Direct";
    const cleanDevice = args.device || "Desktop";
    const cleanBrowser = args.browser || "Unknown";
    const cleanOs = args.os || "Unknown";

    return await ctx.db.insert("LinkAnalyticsTable", {
      agentId: args.agentId,
      ownerUserId: agent.userId,
      ...(visitor && { visitorUserId: visitor._id }),
      architectureName: agent.name,
      visitorSessionId: args.visitorSessionId,
      referrer: cleanReferrer,
      device: cleanDevice,
      browser: cleanBrowser,
      os: cleanOs,
      durationSeconds: 0,
      timestamp: Date.now(),
    });
  },
});

export const CleanDuplicateVisits = mutation({
  args: {
    agentId: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    let visits = await ctx.db.query("LinkAnalyticsTable").collect();
    if (args.agentId && args.agentId !== "all") {
      visits = visits.filter((v) => v.agentId === args.agentId);
    }

    const seenSessions = new Set<string>();
    const toDeleteIds: Id<"LinkAnalyticsTable">[] = [];
    const kept: typeof visits = [];

    // Sort ascending by timestamp to keep earliest record
    visits.sort((a, b) => a.timestamp - b.timestamp);

    for (const v of visits) {
      if (seenSessions.has(v.visitorSessionId)) {
        const existing = kept.find((prev) => prev.visitorSessionId === v.visitorSessionId);
        if (existing) {
          existing.durationSeconds = Math.max(existing.durationSeconds, v.durationSeconds);
        }
        toDeleteIds.push(v._id);
        continue;
      }

      seenSessions.add(v.visitorSessionId);
      kept.push(v);
    }

    for (const id of toDeleteIds) {
      await ctx.db.delete(id);
    }

    return { deletedCount: toDeleteIds.length, keptCount: kept.length };
  },
});

export const HeartbeatVisitDuration = mutation({
  args: {
    visitorSessionId: v.string(),
    additionalSeconds: v.number(),
  },
  handler: async (ctx, args) => {
    const visits = await ctx.db
      .query("LinkAnalyticsTable")
      .withIndex("by_visitorSessionId", (q) =>
        q.eq("visitorSessionId", args.visitorSessionId)
      )
      .collect();

    if (visits.length === 0) {
      return false;
    }

    // If duplicate rows exist with same visitorSessionId, delete extras
    if (visits.length > 1) {
      for (let i = 1; i < visits.length; i++) {
        await ctx.db.delete(visits[i]._id);
      }
    }

    const visit = visits[0];
    const nextDuration = Math.min(
      (visit.durationSeconds || 0) + Math.max(0, args.additionalSeconds),
      86400
    );

    await ctx.db.patch(visit._id, {
      durationSeconds: nextDuration,
    });

    return true;
  },
});

export const GetAgentAnalytics = query({
  args: {
    agentId: v.string(),
  },
  handler: async (ctx, args) => {
    const rawVisits = await ctx.db
      .query("LinkAnalyticsTable")
      .withIndex("by_agentId", (q) => q.eq("agentId", args.agentId))
      .collect();

    const visits = deduplicateVisitsList(rawVisits);

    const totalViews = visits.length;
    const uniqueVisitors = new Set(visits.map(visitorKey)).size;
    const totalDurationSeconds = visits.reduce(
      (acc, v) => acc + (v.durationSeconds || 0),
      0
    );
    const avgDurationSeconds =
      totalViews > 0 ? Math.round(totalDurationSeconds / totalViews) : 0;

    return {
      totalViews,
      uniqueVisitors,
      totalDurationSeconds,
      avgDurationSeconds,
    };
  },
});

// Visits are already deduplicated and sorted oldest first. Attribute each
// browser to its first visit in the period so the unique counts add up.
function audienceBreakdown(visits: VisitRecord[], since: number) {
  type Row = { label: string; views: number; uniqueVisitors: number };
  const devices = new Map<string, Row>();
  const browsers = new Map<string, Row>();
  const os = new Map<string, Row>();
  const sources = new Map<string, Row>();
  const visitors = new Map<string, Row>();
  const frequency = new Map<string, number>();
  let views = 0;

  function add(group: Map<string, Row>, label: string, first: boolean, count = 1) {
    const row = group.get(label) ?? { label, views: 0, uniqueVisitors: 0 };
    row.views += count;
    if (first) row.uniqueVisitors++;
    group.set(label, row);
  }

  for (const visit of visits) {
    if (visit.timestamp < since) continue;
    const key = visitorKey(visit);
    const previous = frequency.get(key) ?? 0;
    frequency.set(key, previous + 1);
    views++;
    add(devices, visit.device || "Unknown", !previous);
    add(browsers, visit.browser || "Unknown", !previous);
    add(os, visit.os || "Unknown", !previous);
    add(sources, visit.referrer || "Direct", !previous);
  }
  for (const count of frequency.values()) {
    add(visitors, count === 1 ? "Single visit" : "Repeat visits", true, count);
  }

  return {
    views, uniqueVisitors: frequency.size,
    devices: [...devices.values()], browsers: [...browsers.values()],
    os: [...os.values()], sources: [...sources.values()], visitors: [...visitors.values()],
  };
}

export const GetUserAnalytics = query({
  args: {
    userId: v.id("UserTable"),
    agentId: v.optional(v.string()),
    audienceStarts: v.optional(v.object({ today: v.number(), week: v.number(), month: v.number() })),
  },
  handler: async (ctx, args) => {
    await requireAuthenticatedUser(ctx, args.userId);
    let rawVisits = await ctx.db
      .query("LinkAnalyticsTable")
      .withIndex("by_ownerUserId", (q) => q.eq("ownerUserId", args.userId))
      .collect();

    if (args.agentId && args.agentId !== "all") {
      rawVisits = rawVisits.filter((v) => v.agentId === args.agentId);
    }

    // Deduplicate any concurrent or redundant visit records
    const visits = deduplicateVisitsList(rawVisits);

    const totalViews = visits.length;
    const uniqueVisitors = new Set(visits.map(visitorKey)).size;
    const totalDurationSeconds = visits.reduce(
      (acc, v) => acc + (v.durationSeconds || 0),
      0
    );
    const avgDurationSeconds =
      totalViews > 0 ? Math.round(totalDurationSeconds / totalViews) : 0;

    // 1. Group by Architecture
    const archMap = new Map<
      string,
      {
        agentId: string;
        name: string;
        views: number;
        uniqueSet: Set<string>;
        totalDurationSeconds: number;
      }
    >();

    visits.forEach((v) => {
      const existing = archMap.get(v.agentId) || {
        agentId: v.agentId,
        name: v.architectureName || "Untitled Architecture",
        views: 0,
        uniqueSet: new Set<string>(),
        totalDurationSeconds: 0,
      };

      existing.views += 1;
      existing.uniqueSet.add(visitorKey(v));
      existing.totalDurationSeconds += v.durationSeconds || 0;
      archMap.set(v.agentId, existing);
    });

    const byArchitecture = Array.from(archMap.values())
      .map((item) => ({
        agentId: item.agentId,
        name: item.name,
        views: item.views,
        uniqueVisitors: item.uniqueSet.size,
        totalDurationSeconds: item.totalDurationSeconds,
        avgDurationSeconds:
          item.views > 0
            ? Math.round(item.totalDurationSeconds / item.views)
            : 0,
      }))
      .sort((a, b) => b.views - a.views);

    // 2. Group by Device, Browser and OS
    // 3. Group by Referrer and visit frequency
    const midnight = new Date().setUTCHours(0, 0, 0, 0);
    const starts = args.audienceStarts ?? { today: midnight, week: midnight - 6 * 86400000, month: midnight - 29 * 86400000 };
    const audience = {
      all: audienceBreakdown(visits, 0),
      today: audienceBreakdown(visits, starts.today),
      week: audienceBreakdown(visits, starts.week),
      month: audienceBreakdown(visits, starts.month),
    };

    // 4. Daily Trends (last 14 days)
    const now = new Date();
    const dayMap = new Map<string, { date: string; views: number; durationSeconds: number }>();
    for (let i = 13; i >= 0; i--) {
      const d = new Date(now);
      d.setDate(d.getDate() - i);
      const key = d.toISOString().split("T")[0]; // YYYY-MM-DD
      const label = d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
      dayMap.set(key, { date: label, views: 0, durationSeconds: 0 });
    }

    visits.forEach((v) => {
      const visitDate = new Date(v.timestamp);
      const key = visitDate.toISOString().split("T")[0];
      const entry = dayMap.get(key);
      if (entry) {
        entry.views += 1;
        entry.durationSeconds += v.durationSeconds || 0;
      }
    });

    const dailyTrends = Array.from(dayMap.values());

    // 5. Recent Visits (latest 20)
    const latest = visits.slice(-20).reverse();
    const ids = new Set(latest.flatMap(visit => visit.visitorUserId ? [visit.visitorUserId] : []));
    const profiles = new Map(await Promise.all([...ids].map(async id => {
      const user = await ctx.db.get(id);
      const profile = user ? { name: user.name, email: user.email, imageUrl: user.imageUrl } : null;
      return [id, profile] as const;
    })));
    const recentVisits = latest.map((v) => ({
      visitor: v.visitorUserId ? profiles.get(v.visitorUserId) ?? null : null,
      id: v._id || v.visitorSessionId,
      agentId: v.agentId,
      architectureName: v.architectureName,
      timestamp: v.timestamp,
      device: v.device || "Desktop",
      browser: v.browser || "Unknown",
      os: v.os || "Unknown",
      referrer: v.referrer || "Direct",
      durationSeconds: v.durationSeconds || 0,
    }));

    return {
      totalViews,
      uniqueVisitors,
      totalDurationSeconds,
      avgDurationSeconds,
      byArchitecture,
      audience,
      // Keep previously loaded dashboards compatible during deployment.
      byDevice: audience.all.devices.map(({ label: device, views: count }) => ({
        device, count, percentage: Math.round(count / totalViews * 100),
      })),
      byReferrer: audience.all.sources.map(({ label: referrer, views: count }) => ({
        referrer, count, percentage: Math.round(count / totalViews * 100),
      })).sort((a, b) => b.count - a.count),
      dailyTrends,
      recentVisits,
    };
  },
});
