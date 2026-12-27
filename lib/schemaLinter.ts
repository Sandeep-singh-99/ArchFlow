/**
 * Pure client-side schema linter over React Flow nodes and edges.
 * Catches common SQL/NoSQL modeling issues before DDL export or sharing.
 */

export type IssueSeverity = "error" | "warning";

export type IssueCode =
  | "missing_primary_key"
  | "broken_edge_handle"
  | "duplicate_table_name"
  | "duplicate_column_name"
  | "unindexed_foreign_key";

export interface SchemaIssue {
  id: string;
  code: IssueCode;
  severity: IssueSeverity;
  title: string;
  detail: string;
  nodeId?: string;
  edgeId?: string;
}

interface LintColumn {
  id?: string;
  name?: string;
  isPk?: boolean;
  isFk?: boolean;
  isUnique?: boolean;
}

interface LintNode {
  id: string;
  type?: string;
  data?: Record<string, unknown>;
}

interface LintEdge {
  id: string;
  source: string;
  target: string;
  sourceHandle?: string | null;
  targetHandle?: string | null;
}

function getNodeName(node: LintNode): string {
  const data = node.data || {};
  const raw = data.name ?? data.tableName ?? data.label ?? node.id;
  return typeof raw === "string" && raw.trim() ? raw.trim() : node.id;
}

function parseColumns(value: unknown): LintColumn[] {
  if (!Array.isArray(value)) return [];
  return value.map((item) => {
    if (typeof item === "string") {
      return { name: item.split(/\s+/)[0] };
    }
    if (item && typeof item === "object") {
      const rec = item as Record<string, unknown>;
      return {
        id: typeof rec.id === "string" ? rec.id : undefined,
        name: typeof rec.name === "string" ? rec.name : undefined,
        isPk: Boolean(rec.isPk),
        isFk: Boolean(rec.isFk),
        isUnique: Boolean(rec.isUnique),
      };
    }
    return {};
  });
}

function isSqlTable(node: LintNode): boolean {
  return node.type === "SqlTableNode" || node.type === "Table";
}

function isNosqlCollection(node: LintNode): boolean {
  return node.type === "NosqlCollectionNode" || node.type === "Collection";
}

function normalizeColToken(raw: string): string {
  return raw.trim().split(/\s+/)[0].replace(/[`"'()]/g, "").toLowerCase();
}

export function lintSchema(nodes: LintNode[], edges: LintEdge[]): SchemaIssue[] {
  const issues: SchemaIssue[] = [];
  const nodeMap = new Map(nodes.map((n) => [n.id, n]));

  // Build indexed (table, column) set from SqlIndexNode entries
  const indexedColumns = new Set<string>();
  for (const node of nodes) {
    if (node.type !== "SqlIndexNode") continue;
    const data = node.data || {};
    const tableName = typeof data.tableName === "string" ? data.tableName.trim().toLowerCase() : "";
    if (!tableName || !Array.isArray(data.columns)) continue;
    for (const col of data.columns) {
      if (typeof col === "string" && col.trim()) {
        indexedColumns.add(`${tableName}.${normalizeColToken(col)}`);
      }
    }
  }

  // Track duplicate table / collection names
  const nameCounts = new Map<string, LintNode[]>();

  for (const node of nodes) {
    if (!isSqlTable(node) && !isNosqlCollection(node)) continue;
    const displayName = getNodeName(node);
    const key = displayName.toLowerCase();
    const bucket = nameCounts.get(key) ?? [];
    bucket.push(node);
    nameCounts.set(key, bucket);

    if (isSqlTable(node)) {
      const cols = parseColumns(node.data?.columns);

      // 1. Missing primary key
      if (!cols.some((c) => c.isPk)) {
        issues.push({
          id: `missing-pk-${node.id}`,
          code: "missing_primary_key",
          severity: "error",
          title: `Missing primary key on ${displayName}`,
          detail: "Add a column marked as PK for reliable joins, updates, and replication.",
          nodeId: node.id,
        });
      }

      // 2. Duplicate column names within table
      const seenCols = new Map<string, number>();
      for (const col of cols) {
        const colName = col.name?.trim();
        if (!colName) continue;
        const colKey = colName.toLowerCase();
        seenCols.set(colKey, (seenCols.get(colKey) ?? 0) + 1);
      }
      for (const [colKey, count] of seenCols) {
        if (count > 1) {
          issues.push({
            id: `dup-col-${node.id}-${colKey}`,
            code: "duplicate_column_name",
            severity: "error",
            title: `Duplicate column "${colKey}" in ${displayName}`,
            detail: `Found ${count} columns with the same name.`,
            nodeId: node.id,
          });
        }
      }

      // 3. Foreign key columns without an index
      for (const col of cols) {
        const colName = col.name?.trim();
        if (!colName || !col.isFk || col.isPk || col.isUnique) continue;
        const fkKey = `${displayName.toLowerCase()}.${colName.toLowerCase()}`;
        if (!indexedColumns.has(fkKey)) {
          issues.push({
            id: `unindexed-fk-${node.id}-${colName.toLowerCase()}`,
            code: "unindexed_foreign_key",
            severity: "warning",
            title: `Unindexed FK ${displayName}.${colName}`,
            detail: "Foreign keys without an index can slow down JOINs and CASCADE deletes.",
            nodeId: node.id,
          });
        }
      }
    }

    if (isNosqlCollection(node)) {
      const fields = parseColumns(node.data?.fields);
      const seenFields = new Map<string, number>();
      for (const field of fields) {
        const fieldName = field.name?.trim();
        if (!fieldName) continue;
        const fieldKey = fieldName.toLowerCase();
        seenFields.set(fieldKey, (seenFields.get(fieldKey) ?? 0) + 1);
      }
      for (const [fieldKey, count] of seenFields) {
        if (count > 1) {
          issues.push({
            id: `dup-field-${node.id}-${fieldKey}`,
            code: "duplicate_column_name",
            severity: "error",
            title: `Duplicate field "${fieldKey}" in ${displayName}`,
            detail: `Found ${count} fields with the same name.`,
            nodeId: node.id,
          });
        }
      }
    }
  }

  for (const [, dupNodes] of nameCounts) {
    if (dupNodes.length < 2) continue;
    const dupName = getNodeName(dupNodes[0]);
    for (const node of dupNodes) {
      issues.push({
        id: `dup-table-${node.id}`,
        code: "duplicate_table_name",
        severity: "error",
        title: `Duplicate name "${dupName}"`,
        detail: `${dupNodes.length} tables/collections share this name.`,
        nodeId: node.id,
      });
    }
  }

  // 4. Orphaned or broken edge handles
  const validHandlesForNode = (node: LintNode): Set<string> | null => {
    if (isSqlTable(node)) {
      const cols = parseColumns(node.data?.columns);
      const set = new Set<string>(["top", "bottom", "left", "right"]);
      cols.forEach((col, idx) => {
        const key = col.id || col.name || `col-${idx}`;
        set.add(`col-${key}-left`);
        set.add(`col-${key}-right`);
      });
      return set;
    }
    if (isNosqlCollection(node)) {
      const fields = parseColumns(node.data?.fields);
      const set = new Set<string>(["top", "bottom", "left", "right"]);
      fields.forEach((field, idx) => {
        const key = field.id || field.name || `field-${idx}`;
        set.add(`field-${key}-left`);
        set.add(`field-${key}-right`);
      });
      return set;
    }
    return null;
  };

  for (const edge of edges) {
    const sourceNode = nodeMap.get(edge.source);
    const targetNode = nodeMap.get(edge.target);

    if (!sourceNode || !targetNode) {
      issues.push({
        id: `orphan-edge-${edge.id}`,
        code: "broken_edge_handle",
        severity: "error",
        title: "Orphaned relationship edge",
        detail: `References a missing ${!sourceNode ? "source" : "target"} node.`,
        edgeId: edge.id,
        nodeId: sourceNode?.id ?? targetNode?.id,
      });
      continue;
    }

    const srcHandles = validHandlesForNode(sourceNode);
    if (srcHandles && edge.sourceHandle && !srcHandles.has(edge.sourceHandle)) {
      issues.push({
        id: `bad-src-handle-${edge.id}`,
        code: "broken_edge_handle",
        severity: "error",
        title: `Broken edge on ${getNodeName(sourceNode)}`,
        detail: `Source handle "${edge.sourceHandle}" no longer exists.`,
        edgeId: edge.id,
        nodeId: sourceNode.id,
      });
      continue;
    }

    const tgtHandles = validHandlesForNode(targetNode);
    if (tgtHandles && edge.targetHandle && !tgtHandles.has(edge.targetHandle)) {
      issues.push({
        id: `bad-tgt-handle-${edge.id}`,
        code: "broken_edge_handle",
        severity: "error",
        title: `Broken edge on ${getNodeName(targetNode)}`,
        detail: `Target handle "${edge.targetHandle}" no longer exists.`,
        edgeId: edge.id,
        nodeId: targetNode.id,
      });
    }
  }

  // Errors first, then warnings
  return issues.sort((a, b) =>
    a.severity === b.severity ? 0 : a.severity === "error" ? -1 : 1
  );
}
