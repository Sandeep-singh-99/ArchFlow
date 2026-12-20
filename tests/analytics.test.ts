import assert from "node:assert/strict";
import test from "node:test";
import { newPreviewSession } from "@/lib/previewSession";
import { GetAgentAnalytics, GetUserAnalytics } from "@/convex/analytics";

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

function context(rows: typeof visits) {
  return { db: { query: () => ({ withIndex: () => ({ collect: async () => rows }) }) } };
}

type Query<Result> = {
  _handler: (ctx: ReturnType<typeof context>, args: { userId?: string; agentId?: string }) => Promise<Result>;
};
type Counts = { totalViews: number; uniqueVisitors: number; totalDurationSeconds: number };
const summary = GetUserAnalytics as unknown as Query<Counts & {
  byArchitecture: { agentId: string; views: number; uniqueVisitors: number }[];
}>;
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
