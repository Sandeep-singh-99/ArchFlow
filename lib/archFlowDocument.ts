import type { Agent, SchemaNode, SchemaEdge } from "@/types/AgentTypes";
import type { ArchFlowDocument, ArchFlowColumn, ArchFlowEdge } from "@/types/ArchFlowDocument";
import { getSchemaType } from "@/lib/schemaClassifier";

type Diagram = {
  projectId: string;
  projectName: string;
  schemaType: ArchFlowDocument["schemaType"] | "mixed";
  nodes: SchemaNode[];
  edges: SchemaEdge[];
  viewport?: ArchFlowDocument["viewport"];
};
type Source = Pick<Agent, "agentId" | "name" | "schemaType" | "config" | "viewport" | "nodes" | "edges">;

// Persisted React Flow objects are extensible. Only copy diagram properties,
// including inside field definitions, so editor and account metadata stay private.
function scalars(value: unknown, keys: string) {
  const result: Record<string, string | number | boolean> = {};
  if (!value || typeof value !== "object") return result;
  for (const key of keys.split(" ")) {
    const item = (value as Record<string, unknown>)[key];
    if (typeof item === "string" || typeof item === "number" || typeof item === "boolean") {
      result[key] = item;
    }
  }
  return result;
}

function visualNode(node: SchemaNode): SchemaNode {
  const data: Record<string, unknown> = scalars(node.data,
    "kind name label tableName collectionName schema description shardKey validationLevel validationAction " +
    "color theme domainId domainName domainTheme colorTheme text fontSize hasBackground isBold isItalic textAlign " +
    "charset collation comment database engine icon parentSchema functionName returnType language query isMaterialized " +
    "indexType isUnique keys timing events values fromCollection fromField toCollection toField refType isArray " +
    "requiredFields rulesSummary sampleJson version");
  for (const key of ["columns", "fields", "parameters", "attributes", "events", "values", "requiredFields", "keys", "outputs", "indexedColumns"]) {
    const list = node.data?.[key];
    if (Array.isArray(list)) {
      data[key] = list.map(item => {
        if (typeof item === "string") return item;
        const fields = scalars(item,
        "id name type isPk isPrimaryKey isFk isForeignKey isNullable isUnique defaultValue required isArray isIndexed key val description references referencesTable referencesColumn order");
        const ref = scalars(item?.references, "table column");
        if (ref.table) fields.references = [ref.table, ref.column].filter(Boolean).join(".");
        return fields;
      });
    }
  }
  return {
    ...scalars(node, "type parentId extent width height initialWidth initialHeight zIndex hidden sourcePosition targetPosition"),
    id: node.id,
    position: { x: node.position.x, y: node.position.y },
    ...(node.style && { style: scalars(node.style, "width height backgroundColor borderColor borderRadius color fontSize") }),
    ...(node.measured && { measured: scalars(node.measured, "width height") }),
    data,
  };
}

function visualEdge(edge: SchemaEdge): SchemaEdge {
  return {
    ...scalars(edge, "type sourceHandle targetHandle label animated hidden zIndex markerStart markerEnd"),
    id: edge.id,
    source: edge.source,
    target: edge.target,
    ...(edge.style && { style: scalars(edge.style, "stroke strokeWidth strokeDasharray opacity") }),
    ...(edge.data && { data: scalars(edge.data, "kind cardinality onDelete onUpdate label title sourceField targetField sourceColumn targetColumn") }),
  };
}

export function visualDiagram(project: Source): Diagram {
  const nodes = Array.isArray(project.nodes) ? project.nodes
    .filter(node => typeof node?.id === "string" && Number.isFinite(node.position?.x) && Number.isFinite(node.position?.y))
    .map(visualNode) : [];
  const edges = Array.isArray(project.edges) ? project.edges
    .filter(edge => typeof edge?.id === "string" && typeof edge.source === "string" && typeof edge.target === "string")
    .map(visualEdge) : [];
  const sql = nodes.some(n => /^(sql|table$|view$|index$|storedfunction$|trigger$|enum$)/i.test(n.type || "") || n.data.kind === "sql_table");
  const nosql = nodes.some(n => /^(nosql|collection$|document$|reference$|embedded|validationSchema$|subdocument$)/i.test(n.type || "") || n.data.kind === "nosql_collection");
  const mixed = String(project.schemaType || project.config?.schemaType).toLowerCase() === "mixed" || (sql && nosql);
  const dialect = String(project.config?.dialect || project.schemaType || project.config?.schemaType).toLowerCase();
  const engine = dialect === "postgres" ? "postgresql" : dialect;
  let schemaType: Diagram["schemaType"] = getSchemaType(project);
  if (engine === "postgresql" || engine === "mysql" || engine === "sqlite") schemaType = engine;
  else if (mixed) schemaType = "mixed";
  else if (nosql) schemaType = "nosql";
  else if (sql) schemaType = "sql";
  return {
    ...(project.viewport && { viewport: project.viewport }),
    projectId: project.agentId,
    projectName: project.name,
    schemaType,
    nodes,
    edges,
  };
}

function column(raw: unknown, index: number, collection: boolean): ArchFlowColumn {
  const item = typeof raw === "string" ? { name: raw } : raw as Record<string, unknown>;
  const fallback = collection ? `field-${index}` : `col-${index}`;
  const name = String(item.name || item.id || fallback);
  const isPrimaryKey = Boolean(item.isPrimaryKey ?? item.isPk ?? (collection && name === "_id"));
  const references = String(item.references || [item.referencesTable, item.referencesColumn].filter(Boolean).join("."));
  return {
    id: String(item.id || name),
    name,
    type: String(item.type || ""),
    isPrimaryKey,
    isForeignKey: Boolean(item.isForeignKey ?? item.isFk ?? references),
    isUnique: Boolean(item.isUnique ?? isPrimaryKey),
    isNullable: Boolean(item.isNullable ?? !(isPrimaryKey || item.required)),
    isIndexed: Boolean(item.isIndexed),
    defaultValue: String(item.defaultValue ?? ""),
    references,
  };
}

function names(value: unknown): string[] {
  if (typeof value === "string") return [value];
  if (!Array.isArray(value)) return [];
  return value.map(item => typeof item === "string" ? item :
    [item.name, item.order].filter(Boolean).join(" ")).filter(Boolean);
}

function snapshotNode(node: SchemaNode): SchemaNode {
  const { id, position, data } = node;
  const base = { id, position, ...(node.parentId && { parentId: node.parentId }) };
  const key = String(node.type || data.kind || "").toLowerCase().replace(/_/g, "");
  const label = String(data.name || data.label || data.tableName || data.collectionName || id);
  switch (key) {
    case "sqlenumnode":
    case "enum":
      return { ...base, type: "enum", data: { label, values: names(data.values) } };
    case "sqlindexnode":
    case "nosqlindexnode":
    case "index":
      return { ...base, type: "index", data: {
        label, tableName: String(data.tableName || data.collectionName || ""),
        isUnique: Boolean(data.isUnique),
        indexedColumns: names(data.indexedColumns ?? data.columns ?? data.keys),
      } };
    case "sqlviewnode":
    case "materializedview":
    case "view": {
      const isMaterialized = key === "materializedview" || Boolean(data.isMaterialized);
      return { ...base, type: isMaterialized ? "materializedView" : "view", data: {
        label, isMaterialized, query: String(data.query || ""), outputs: names(data.outputs ?? data.columns),
      } };
    }
    case "domaingroupnode":
    case "domaingroup":
    case "group":
      return { ...node, type: "domain", data: { ...data, label } };
  }
  const collection = ["nosqlcollectionnode", "nosqlcollection", "collection", "nosqlembeddednode", "embeddedobject"].includes(key);
  if (!collection && !["sqltablenode", "sqltable", "table"].includes(key)) {
    // Preserve notes and other studio nodes for NoteVault's fallback renderer.
    return node;
  }
  const rows = collection ? data.fields ?? data.columns : data.columns;
  const columns = Array.isArray(rows) ? rows.map((row, i) => column(row, i, collection)) : [];
  return { ...base, type: collection ? "collection" : "table", data: {
    schema: String(data.schema || data.database || (collection ? "app_db" : "public")),
    label, description: String(data.description || ""), columns,
  } };
}

function rowHandle(node: SchemaNode, handle: string | null | undefined, field: unknown,
  other: SchemaNode, relationship: boolean, parent: boolean): string | undefined {
  if (node.type !== "table" && node.type !== "collection") return;
  const rows = node.data.columns as ArchFlowColumn[];
  // Match the full wrapper first. The ID itself can contain "col-" and hyphens.
  const wrapped = typeof handle === "string" && handle.match(/^(?:col|field|embed-field)-(.+)-(?:left|right)$/);
  for (const key of [wrapped && wrapped[1], handle, field]) {
    if (!key || (!wrapped && key === handle && /^(left|right|top|bottom)$/.test(String(key)))) continue;
    const row = rows.find(c => c.id === key) ?? rows.find(c => c.name === key);
    if (row) return row.id;
  }
  // Header-only connections have no explicit row. Only infer unambiguous keys.
  const matches = rows.filter(row => {
    if (other.type === "enum") return row.type === other.data.label;
    if (!relationship) return false;
    return parent ? row.isPrimaryKey : row.references.split(".").includes(String(other.data.label));
  });
  if (matches.length === 1) return matches[0].id;
  if (relationship && !parent) {
    const keys = rows.filter(row => row.isForeignKey);
    if (keys.length === 1) return keys[0].id;
  }
}

function snapshotEdge(edge: SchemaEdge, source: SchemaNode, target: SchemaNode): ArchFlowEdge {
  const types = [source.type, target.type, edge.type, edge.data?.kind, edge.data?.cardinality, edge.label]
    .map(value => String(value).toLowerCase());
  const kind = types.includes("enum") || types.includes("type") ? "type"
    : types.includes("index") ? "index"
    : types.includes("view") || types.includes("materializedview") ? "view" : "relationship";
  const raw = String(edge.data?.cardinality || edge.label || "").toUpperCase();
  const cardinality = /1:1|CROWS-ONE-ONE/.test(raw) ? "1:1" : /[NM]:1/.test(raw) ? "N:1"
    : /[NM]:[NM]/.test(raw) ? "N:M" : "1:N";
  const relationship = kind === "relationship";
  const sourceHandle = rowHandle(source, edge.sourceHandle, edge.data?.sourceField ?? edge.data?.sourceColumn, target, relationship, cardinality !== "N:1");
  const targetHandle = rowHandle(target, edge.targetHandle, edge.data?.targetField ?? edge.data?.targetColumn, source, relationship, cardinality === "N:1");
  const base = {
    id: edge.id, source: source.id, target: target.id,
    ...(sourceHandle && { sourceHandle }), ...(targetHandle && { targetHandle }),
  };
  if (kind !== "relationship") {
    const label = kind === "type" ? "TYPE" : kind === "index" ? "INDEX" : "VIEW";
    return { ...base, type: kind, label, data: { kind } };
  }
  return { ...base, type: "crowsfoot", label: cardinality, data: {
    kind, cardinality,
    sourceCardinality: cardinality.startsWith("1") ? "one" : "many",
    targetCardinality: cardinality.endsWith("1") ? "one" : "many",
  } };
}

export function archFlowDocument(diagram: Diagram, origin: string): ArchFlowDocument {
  const { projectId, projectName, schemaType, viewport } = diagram;
  const id = encodeURIComponent(projectId);
  const nodes = diagram.nodes.map(snapshotNode);
  const byId = new Map(nodes.map(node => [node.id, node]));
  const edges = diagram.edges.flatMap(edge => {
    const source = byId.get(edge.source);
    const target = byId.get(edge.target);
    return source && target ? [snapshotEdge(edge, source, target)] : [];
  });
  return {
    type: "archflow", version: 1, projectName,
    schemaType: schemaType === "mixed" ? "sql" : schemaType,
    shareUrl: `${origin}/api/share/${id}`,
    studioUrl: `${origin}/agent-builder/${id}`,
    exportedAt: new Date().toISOString(),
    viewport: viewport && [viewport.x, viewport.y, viewport.zoom].every(Number.isFinite) && viewport.zoom > 0 ? viewport : { x: 0, y: 0, zoom: 1 },
    nodes, edges,
  };
}

export function archFlowFilename(name: string) {
  const safe = name.replace(/[<>:"/\\|?*]/g, "-").trim().replace(/[. ]+$/, "");
  return `${safe || "diagram"}.archflow`;
}
