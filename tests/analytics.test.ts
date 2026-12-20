import assert from "node:assert/strict";
import test from "node:test";
import type { FunctionReturnType } from "convex/server";
import type { api } from "@/convex/_generated/api";
import { newPreviewSession } from "@/lib/previewSession";
import { GetAgentAnalytics, GetUserAnalytics, RecordLinkVisit } from "@/convex/analytics";

const first = "0ad90fe0-e93e-49aa-a124-e48c26a050b7";
const second = "cf3ca346-75cf-4318-9856-7146d1efc01c";
const visit = (agentId: string, visitorSessionId: string, durationSeconds: number) => ({
  agentId, visitorSessionId, durationSeconds, architectureName: agentId, timestamp: Date.now(),
});

const visits = [
  visit("shop", first + "_1735000000000", 10),
  visit("shop", first + "_1735000000000", 20), // duplicate heartbeat record
  visit("shop", first + "_1736000000000", 30), // same browser, new session
  visit("shop", second + "_1736000000000", 10),
  visit("blog", first + "_1737000000000", 40),
];

const visitor = { name: "Test Visitor", email: "visitor@example.com", imageUrl: "https://img.clerk.com/test" };

function context(rows: typeof visits) {
  return {
    auth: { getUserIdentity: async () => ({ email: "owner@example.com", emailVerified: true }) },
    db: {
      get: async (id: string) => id === "owner" ? { email: "owner@example.com" }
        : id === "visitor" ? { ...visitor, subscription: "private", token: 900 } : null,
      query: () => ({ withIndex: () => ({ collect: async () => rows }) }),
    },
  };
}

type Query<Result> = {
  _handler: (ctx: ReturnType<typeof context>, args: { userId?: string; agentId?: string; audienceStarts?: { today: number; week: number; month: number } }) => Promise<Result>;
};
type Counts = { totalViews: number; uniqueVisitors: number; totalDurationSeconds: number };
const summary = GetUserAnalytics as unknown as Query<FunctionReturnType<typeof api.analytics.GetUserAnalytics>>;
const preview = GetAgentAnalytics as unknown as Query<Counts>;

test("repeat sessions count as views but only one visitor per browser on the same link", async () => {
  const filtered = await summary._handler(context(visits), { userId: "owner", agentId: "shop" });
  const share = await preview._handler(context(visits.filter(v => v.agentId === "shop")), { agentId: "shop" });
  for (const result of [filtered, share]) {
    assert.equal(result.totalViews, 3);
    assert.equal(result.uniqueVisitors, 2);
    assert.equal(result.totalDurationSeconds, 60);
  }
});

test("all-project totals and individual project rows count distinct browsers independently", async () => {
  const data = await summary._handler(context(visits), { userId: "owner", agentId: "all" });
  assert.equal(data.totalViews, 4);
  assert.equal(data.uniqueVisitors, 2);
  assert.deepEqual(data.byArchitecture.map(row => [row.agentId, row.views, row.uniqueVisitors]),
    [["shop", 3, 2], ["blog", 1, 1]]);
});

test("refresh and revisit add views for one browser, including its earlier timestamped visits", async () => {
  const saved = new Map([["archflow_visitor_id", first]]);
  const browser = {
    getItem: (key: string) => saved.get(key) ?? null,
    setItem: (key: string, value: string) => saved.set(key, value),
  };
  const open = () => visit("shop", newPreviewSession(browser), 10);
  const initial = open();
  const refresh = open();
  const revisit = open();
  const rows = [visit("shop", first + "_1735000000000", 20), initial, refresh, revisit, revisit];
  const data = await summary._handler(context(rows), { userId: "owner", agentId: "shop" });
  assert.equal(data.totalViews, 4);
  assert.equal(data.uniqueVisitors, 1);
  assert.equal(data.totalDurationSeconds, 50);
  assert.equal(data.byArchitecture[0].views, 4);
  assert.equal(data.byArchitecture[0].uniqueVisitors, 1);
});

test("audience ranges include local midnight and attribute unique browsers to the first source within each period", async () => {
  const audienceStarts = { today: 500, week: 300, month: 100 };
  const rows = [
    { ...visit("shop", first + "_1735000000004", 10), timestamp: 550, referrer: "Slack", browser: "Chrome", os: "Windows", device: "Desktop" },
    { ...visit("shop", first + "_1735000000003", 10), timestamp: 500, referrer: "GitHub", browser: "Chrome", os: "Windows", device: "Desktop" },
    { ...visit("shop", first + "_1735000000002", 10), timestamp: 300, referrer: "Direct" },
    { ...visit("shop", second + "_1735000000001", 10), timestamp: 100 },
    { ...visit("shop", second + "_1735000000000", 10), timestamp: 99 },
    { ...visit("blog", second + "_1735000000005", 10), timestamp: 501 },
  ];
  const { audience, totalViews } = await summary._handler(context(rows), { userId: "owner", agentId: "shop", audienceStarts });
  assert.equal(totalViews, 5);
  assert.deepEqual([audience.today.views, audience.week.views, audience.month.views, audience.all.views], [2, 3, 4, 5]);
  assert.deepEqual(audience.today.sources, [
    { label: "GitHub", views: 1, uniqueVisitors: 1 },
    { label: "Slack", views: 1, uniqueVisitors: 0 },
  ]);
  assert.equal(audience.week.sources[0].label, "Direct");
  assert.equal(audience.week.sources[0].uniqueVisitors, 1);
  assert.deepEqual(audience.today.browsers, [{ label: "Chrome", views: 2, uniqueVisitors: 1 }]);
  assert.deepEqual(audience.today.os, [{ label: "Windows", views: 2, uniqueVisitors: 1 }]);
  assert.deepEqual(audience.today.devices, [{ label: "Desktop", views: 2, uniqueVisitors: 1 }]);
  assert.deepEqual(audience.month.visitors, [
    { label: "Single visit", views: 1, uniqueVisitors: 1 },
    { label: "Repeat visits", views: 3, uniqueVisitors: 1 },
  ]);
  for (const period of Object.values(audience)) {
    for (const key of ["devices", "browsers", "os", "sources", "visitors"] as const) {
      assert.equal(period[key].reduce((sum, row) => sum + row.views, 0), period.views);
      assert.equal(period[key].reduce((sum, row) => sum + row.uniqueVisitors, 0), period.uniqueVisitors);
    }
  }
});

test("an empty audience has zero counts and no rows", async () => {
  const { audience } = await summary._handler(context([]), { userId: "owner" });
  assert.deepEqual(audience.today, { views: 0, uniqueVisitors: 0, devices: [], browsers: [], os: [], sources: [], visitors: [] });
});

test("only the owner can read profiles and anonymous visits stay separate on the same browser", async () => {
  const rows = [
    { ...visit("shop", first + "_1735000000000", 10), visitorUserId: "visitor", timestamp: 1 },
    { ...visit("shop", first + "_1735000000001", 20), timestamp: 2 },
  ];
  const ctx = context(rows);
  const data = await summary._handler(ctx, { userId: "owner" });
  assert.equal(data.totalViews, 2);
  assert.equal(data.uniqueVisitors, 1);
  assert.deepEqual(data.recentVisits.map(v => v.visitor), [null, visitor]);
  assert.doesNotMatch(JSON.stringify(await preview._handler(ctx, { agentId: "shop" })), /visitor@example.com/);
  await assert.rejects(summary._handler(ctx, { userId: "visitor" }), /Forbidden/);
  ctx.auth.getUserIdentity = async () => ({ email: "owner@example.com", emailVerified: false });
  await assert.rejects(summary._handler(ctx, { userId: "owner" }), /Forbidden/);
});

test("visit recording uses the verified server identity and accepts guests without an account", async () => {
  const record = RecordLinkVisit as unknown as {
    _handler: (ctx: unknown, args: { agentId: string; visitorSessionId: string }) => Promise<unknown>;
  };
  const saved: { visitorUserId?: string }[] = [];
  let published = true;
  for (const identity of [null, { email: visitor.email, emailVerified: false }, { email: visitor.email, emailVerified: true }]) {
    const ctx = {
      auth: { getUserIdentity: async () => identity },
      db: {
        query: (table: string) => ({
          withIndex: () => ({
            collect: async () => [],
            first: async () => table === "AgentTable"
              ? { name: "Shop", userId: "owner", published }
              : { _id: "visitor", ...visitor },
          }),
        }),
        insert: async (_table: string, row: { visitorUserId?: string }) => saved.push(row),
      },
    };
    const args = { agentId: "shop", visitorSessionId: crypto.randomUUID() };
    await record._handler(ctx, args);
    published = false;
    assert.equal(await record._handler(ctx, args), null);
    published = true;
  }
  assert.deepEqual(saved.map(row => row.visitorUserId), [undefined, undefined, "visitor"]);
  assert.doesNotMatch(JSON.stringify(saved), /visitor@example.com/);
});
