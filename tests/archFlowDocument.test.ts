import assert from "node:assert/strict";
import test from "node:test";
import { GET } from "@/app/api/share/[shareId]/route";
import { GetSharedProject } from "@/convex/agent";
import { archFlowDocument, archFlowFilename, visualDiagram } from "@/lib/archFlowDocument";

const origin = "https://archflow.example";
const project = {
  agentId: "demo",
  name: "Shop & Orders",
  schemaType: "sql",
  published: true,
  updatedAt: 42,
  userId: "private",
  agentToolConfig: { token: "private" },
  config: { billing: "private" },
  nodes: [
    { id: "a", type: "SqlTableNode", position: { x: 10, y: 20 }, selected: true,
      data: { name: "orders", userId: "private", columns: [{ name: "id", isPk: true, token: "private" }] } },
    { id: "b", type: "Collection", position: { x: 50, y: 80 }, data: { name: "events" } },
  ],
  edges: [{ id: "ab", source: "a", target: "b", sourceHandle: "id",
    data: { cardinality: "1:N", internal: "private" } }],
};

test("snapshots keep the viewport, name and sync URL without publishing", () => {
  const viewport = { x: 2, y: 3, zoom: 0.75 };
  const doc = archFlowDocument(visualDiagram({ ...project, viewport }), origin);
  assert.equal(doc.type, "archflow");
  assert.equal(doc.version, 1);
  assert.equal(doc.schemaType, "sql");
  assert.deepEqual(doc.viewport, viewport);
  assert.equal(doc.shareUrl, origin + "/api/share/demo");
  assert.equal(archFlowFilename(project.name), "Shop & Orders.archflow");
  assert.equal(archFlowFilename("..."), "diagram.archflow");
  assert.equal(visualDiagram({ ...project, nodes: [] }).schemaType, "sql");
  assert.equal(visualDiagram({ ...project, nodes: project.nodes.slice(1) }).schemaType, "nosql");
});

test("public query and HTTP response respect publication and revocation", async t => {
  let row: typeof project | null = null;
  const ctx = { db: { query: () => ({ withIndex: () => ({ first: async () => row }) }) } };
  const query = GetSharedProject as unknown as {
    _handler: (context: typeof ctx, args: { agentId: string }) => Promise<unknown>;
  };
  const previous = process.env.NEXT_PUBLIC_CONVEX_URL;
  process.env.NEXT_PUBLIC_CONVEX_URL = "https://example.convex.cloud";
  t.after(() => {
    if (previous === undefined) delete process.env.NEXT_PUBLIC_CONVEX_URL;
    else process.env.NEXT_PUBLIC_CONVEX_URL = previous;
  });
  t.mock.method(globalThis, "fetch", async (_url: string, init: RequestInit) => {
    const { path, args } = JSON.parse(String(init.body));
    assert.equal(path, "agent:GetSharedProject");
    assert.equal(args[0].agentId, "demo");
    const value = await query._handler(ctx, args[0]);
    if (value) {
      assert.deepEqual(Object.keys(value).sort(), ["edges", "nodes", "projectId", "projectName", "schemaType", "updatedAt"]);
      assert.doesNotMatch(JSON.stringify(value), /private|selected/);
    }
    return Response.json({ status: "success", value });
  });
  const request = () => GET(new Request(origin + "/api/share/demo"), { params: Promise.resolve({ shareId: "demo" }) });
  assert.equal((await request()).status, 404);
  row = project;
  const response = await request();
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "no-store");
  const doc = await response.json();
  assert.equal(doc.shareUrl, origin + "/api/share/demo");
  assert.equal(doc.studioUrl, origin + "/agent-builder/demo");
  assert.equal(doc.updatedAt, undefined);
  assert.equal(new Date(doc.exportedAt).toISOString(), doc.exportedAt);
  assert.deepEqual(doc.viewport, { x: 0, y: 0, zoom: 1 });
  assert.deepEqual(Object.keys(doc).sort(), ["edges", "exportedAt", "nodes", "projectName", "schemaType", "shareUrl", "studioUrl", "type", "version", "viewport"]);
  assert.equal(doc.nodes[0].data.columns[0].isPrimaryKey, true);
  assert.equal(doc.edges[0].sourceHandle, "id");
  assert.equal(doc.edges[0].data.cardinality, "1:N");
  row = { ...project, published: false };
  assert.equal((await request()).status, 404);
});

test("SQL and NoSQL rows, grouped positions and every edge kind survive JSON serialization", () => {
  const position = { x: -30.25, y: 123.75 };
  const viewport = { x: 15, y: -55, zoom: 1.125 };
  const graph = {
    ...project, schemaType: "postgresql", viewport,
    nodes: [
      { id: "domain", type: "DomainGroupNode", position, data: { name: "Sales" } },
      { id: "users", type: "SqlTableNode", parentId: "domain", position, data: {
        name: "users", description: "Users table", columns: [
          { id: "col-id-1", name: "id", type: "UUID", isPk: true, defaultValue: "gen_random_uuid()" },
          { id: "role-id", name: "role", type: "UserRole" },
        ],
      } },
      { id: "orders", type: "NosqlCollectionNode", position, data: { name: "orders",
        fields: [{ id: "fk-5", name: "user_id", type: "UUID", required: true, references: "users.id", isIndexed: true }] } },
      { id: "roles", type: "SqlEnumNode", position, data: { label: "UserRole", values: ["Student", "Teacher"] } },
      { id: "idx", type: "SqlIndexNode", position, data: { label: "idx_users", tableName: "users", columns: ["id ASC"], isUnique: true } },
      { id: "v", type: "SqlViewNode", position, data: { label: "Progress", isMaterialized: true, query: "SELECT id FROM users", columns: ["id"] } },
    ],
    edges: [
      { id: "a", source: "users", target: "orders", sourceHandle: "col-col-id-1-right", targetHandle: "field-user_id-left", data: { cardinality: "1:N" } },
      { id: "b", source: "roles", target: "users", sourceHandle: "right", targetHandle: "col-role-id-left" },
      { id: "c", source: "idx", target: "users", targetHandle: "top" },
      { id: "d", source: "users", target: "v", sourceHandle: "bottom" },
    ],
  };
  const doc = JSON.parse(JSON.stringify(archFlowDocument(visualDiagram(graph), origin)));
  assert.equal(doc.schemaType, "postgresql");
  assert.deepEqual(doc.viewport, viewport);
  assert.deepEqual(doc.nodes[1], {
    id: "users", type: "table", parentId: "domain", position,
    data: { label: "users", schema: "public", description: "Users table", columns: [
      { id: "col-id-1", name: "id", type: "UUID", isPrimaryKey: true, isForeignKey: false,
        isUnique: true, isNullable: false, isIndexed: false, defaultValue: "gen_random_uuid()", references: "" },
      { id: "role-id", name: "role", type: "UserRole", isPrimaryKey: false, isForeignKey: false,
        isUnique: false, isNullable: true, isIndexed: false, defaultValue: "", references: "" },
    ] },
  });
  assert.equal(doc.nodes[2].type, "collection");
  assert.equal(doc.nodes[2].data.columns[0].references, "users.id");
  assert.deepEqual(doc.nodes[3].data, { label: "UserRole", values: ["Student", "Teacher"] });
  assert.deepEqual(doc.nodes[4].data, { label: "idx_users", tableName: "users", indexedColumns: ["id ASC"], isUnique: true });
  assert.equal(doc.nodes[5].type, "materializedView");
  assert.deepEqual(doc.nodes[5].data.outputs, ["id"]);
  assert.deepEqual(doc.edges, [
    { id: "a", type: "crowsfoot", source: "users", target: "orders", sourceHandle: "col-id-1", targetHandle: "fk-5",
      label: "1:N", data: { kind: "relationship", cardinality: "1:N", sourceCardinality: "one", targetCardinality: "many" } },
    { id: "b", type: "type", source: "roles", target: "users", targetHandle: "role-id", label: "TYPE", data: { kind: "type" } },
    { id: "c", type: "index", source: "idx", target: "users", label: "INDEX", data: { kind: "index" } },
    { id: "d", type: "view", source: "users", target: "v", label: "VIEW", data: { kind: "view" } },
  ]);
});
