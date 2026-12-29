/**
 * Stateless Neon PostgreSQL connection validation and information_schema
 * to React Flow (SqlTableNode + erRelationship) graph builder.
 */

import type { Edge, Node } from "@xyflow/react";

export interface IntrospectedTable {
  table_schema: string;
  table_name: string;
}

export interface IntrospectedColumn {
  table_schema: string;
  table_name: string;
  column_name: string;
  data_type: string;
  udt_schema?: string | null;
  udt_name?: string | null;
  is_nullable: string;
  column_default?: string | null;
  character_maximum_length?: number | null;
  numeric_precision?: number | null;
  numeric_scale?: number | null;
  ordinal_position?: number;
}

export interface IntrospectedCustomType {
  type_schema: string;
  type_name: string;
  type_kind: "enum" | "domain" | "composite";
  values: string[];
}

export interface IntrospectedPolicy {
  schemaname: string;
  tablename: string;
  policyname: string;
  cmd: string;
  roles: string[] | string | null;
  qual?: string | null;
  with_check?: string | null;
}

export interface IntrospectedConstraint {
  table_schema: string;
  table_name: string;
  column_name: string;
  constraint_type: string;
}

export interface IntrospectedForeignKey {
  source_schema: string;
  source_table: string;
  source_column: string;
  target_schema: string;
  target_table: string;
  target_column: string;
  constraint_name: string;
  delete_rule?: string | null;
}

export interface NeonGraphResult {
  schemas: string[];
  nodes: Node[];
  edges: Edge[];
  tableCount: number;
  edgeCount: number;
  columnCount: number;
  enumCount: number;
  customTypeCount: number;
  policyCount: number;
}

type UrlValidationResult =
  | { ok: true; url: string; host: string; database: string }
  | { ok: false; error: string };

const PRIVATE_IPV4 =
  /^(?:10\.\d{1,3}\.\d{1,3}\.\d{1,3}|127\.\d{1,3}\.\d{1,3}\.\d{1,3}|169\.254\.\d{1,3}\.\d{1,3}|192\.168\.\d{1,3}\.\d{1,3}|172\.(?:1[6-9]|2\d|3[0-1])\.\d{1,3}\.\d{1,3}|0\.0\.0\.0)$/;

export function validateNeonConnectionUrl(raw: string): UrlValidationResult {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { ok: false, error: "Enter a Neon PostgreSQL connection string." };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, error: "Invalid connection string format." };
  }

  if (parsed.protocol !== "postgres:" && parsed.protocol !== "postgresql:") {
    return { ok: false, error: "Connection string must start with postgres:// or postgresql://." };
  }

  const host = parsed.hostname.toLowerCase();
  if (!host) {
    return { ok: false, error: "Connection string is missing a hostname." };
  }

  if (
    host === "localhost" ||
    host === "::1" ||
    host === "[::1]" ||
    host.endsWith(".local") ||
    PRIVATE_IPV4.test(host)
  ) {
    return { ok: false, error: "Private or local database hosts are not allowed." };
  }

  const database = parsed.pathname.replace(/^\/+/, "");
  if (!database) {
    return { ok: false, error: "Connection string is missing a database name." };
  }

  let hasSslMode = false;
  for (const [rawKey, rawVal] of parsed.searchParams.entries()) {
    if (rawKey.toLowerCase() === "sslmode") {
      hasSslMode = true;
      const sslMode = rawVal.toLowerCase();
      if (sslMode === "disable" || sslMode === "allow" || sslMode === "prefer") {
        return { ok: false, error: "Insecure sslmode is not allowed. Use sslmode=require." };
      }
    }
  }
  if (!hasSslMode) {
    parsed.searchParams.set("sslmode", "require");
  }

  return { ok: true, url: parsed.toString(), host, database };
}

function normalizeTypeValues(raw: unknown): string[] {
  if (Array.isArray(raw)) {
    return raw.map((v) => String(v)).filter(Boolean);
  }
  if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (trimmed.startsWith("{") && trimmed.endsWith("}")) {
      const inner = trimmed.slice(1, -1).trim();
      if (!inner) return [];
      return inner
        .split(",")
        .map((v) => v.trim().replace(/^"(.*)"$/, "$1").replace(/\\"/g, '"'))
        .filter(Boolean);
    }
    if (trimmed) return [trimmed];
  }
  return [];
}

function formatSqlType(col: IntrospectedColumn): string {
  const raw = (col.data_type || col.udt_name || "TEXT").toUpperCase();
  if (raw === "CHARACTER VARYING") {
    return col.character_maximum_length ? `VARCHAR(${col.character_maximum_length})` : "VARCHAR";
  }
  if (raw === "CHARACTER") {
    return col.character_maximum_length ? `CHAR(${col.character_maximum_length})` : "CHAR";
  }
  if (raw === "NUMERIC" || raw === "DECIMAL") {
    if (col.numeric_precision != null) {
      return col.numeric_scale != null && col.numeric_scale > 0
        ? `${raw}(${col.numeric_precision},${col.numeric_scale})`
        : `${raw}(${col.numeric_precision})`;
    }
    return raw;
  }
  if (raw === "TIMESTAMP WITHOUT TIME ZONE") return "TIMESTAMP";
  if (raw === "TIMESTAMP WITH TIME ZONE") return "TIMESTAMPTZ";
  if (raw === "TIME WITHOUT TIME ZONE") return "TIME";
  if (raw === "TIME WITH TIME ZONE") return "TIMETZ";
  if (raw === "USER-DEFINED" && col.udt_name) return col.udt_name.toUpperCase();
  if (raw === "ARRAY" && col.udt_name) return `${col.udt_name.replace(/^_/, "").toUpperCase()}[]`;
  return raw;
}

export function buildGraphFromIntrospection(
  tables: IntrospectedTable[],
  columns: IntrospectedColumn[],
  constraints: IntrospectedConstraint[],
  foreignKeys: IntrospectedForeignKey[],
  schemaFilter?: string,
  customTypes: IntrospectedCustomType[] = [],
  policies: IntrospectedPolicy[] = []
): NeonGraphResult {
  const schemas = Array.from(
    new Set([
      ...tables.map((t) => t.table_schema),
      ...customTypes.map((t) => t.type_schema),
      ...policies.map((p) => p.schemaname),
    ])
  ).sort();
  const activeTables =
    schemaFilter && schemaFilter !== "all"
      ? tables.filter((t) => t.table_schema === schemaFilter)
      : tables;
  const activeTypes =
    schemaFilter && schemaFilter !== "all"
      ? customTypes.filter((t) => t.type_schema === schemaFilter)
      : customTypes;
  const activePolicies =
    schemaFilter && schemaFilter !== "all"
      ? policies.filter((p) => p.schemaname === schemaFilter)
      : policies;

  const key = (schema: string, table: string) => `${schema}.${table}`;
  const colKey = (schema: string, table: string, col: string) => `${schema}.${table}.${col}`;

  const pkSet = new Set<string>();
  const uniqueSet = new Set<string>();
  for (const c of constraints) {
    const ck = colKey(c.table_schema, c.table_name, c.column_name);
    if (c.constraint_type === "PRIMARY KEY") pkSet.add(ck);
    if (c.constraint_type === "UNIQUE") uniqueSet.add(ck);
  }

  const fkSet = new Set<string>();
  for (const fk of foreignKeys) {
    fkSet.add(colKey(fk.source_schema, fk.source_table, fk.source_column));
  }

  const columnsByTable = new Map<string, IntrospectedColumn[]>();
  for (const col of columns) {
    const tk = key(col.table_schema, col.table_name);
    const list = columnsByTable.get(tk) ?? [];
    list.push(col);
    columnsByTable.set(tk, list);
  }

  const stamp = Date.now();
  const colsPerRow = Math.max(2, Math.ceil(Math.sqrt(activeTables.length || 1)));
  const nodeLookup = new Map<
    string,
    { id: string; colIdByName: Map<string, string>; uniqueCols: Set<string> }
  >();
  let totalColumns = 0;

  const nodes: Node[] = activeTables.map((table, idx) => {
    const id = `table-${stamp}-${idx}`;
    const tk = key(table.table_schema, table.table_name);
    const tableCols = (columnsByTable.get(tk) ?? []).sort(
      (a, b) => (a.ordinal_position ?? 0) - (b.ordinal_position ?? 0)
    );
    const colIdByName = new Map<string, string>();
    const uniqueCols = new Set<string>();

    const mappedColumns = tableCols.map((col, cIdx) => {
      const colId = `col-${cIdx + 1}`;
      const ck = colKey(table.table_schema, table.table_name, col.column_name);
      const isPk = pkSet.has(ck);
      const isUnique = uniqueSet.has(ck);
      if (isUnique || isPk) uniqueCols.add(col.column_name);
      colIdByName.set(col.column_name, colId);
      return {
        id: colId,
        name: col.column_name,
        type: formatSqlType(col),
        isPk,
        isFk: fkSet.has(ck),
        isUnique,
        isNullable: col.is_nullable === "YES" && !isPk,
        ...(col.column_default ? { defaultValue: col.column_default } : {}),
      };
    });

    totalColumns += mappedColumns.length;
    nodeLookup.set(tk, { id, colIdByName, uniqueCols });

    const gridCol = idx % colsPerRow;
    const gridRow = Math.floor(idx / colsPerRow);

    return {
      id,
      type: "SqlTableNode",
      position: { x: 80 + gridCol * 360, y: 80 + gridRow * 280 },
      data: {
        label: table.table_name,
        name: table.table_name,
        schema: table.table_schema,
        columns: mappedColumns,
      },
    };
  });

  const seenEdges = new Set<string>();
  const edges: Edge[] = [];
  foreignKeys.forEach((fk, idx) => {
    const sourceNode = nodeLookup.get(key(fk.source_schema, fk.source_table));
    const targetNode = nodeLookup.get(key(fk.target_schema, fk.target_table));
    if (!sourceNode || !targetNode) return;

    const dedupeKey = `${fk.constraint_name}:${fk.source_schema}.${fk.source_table}.${fk.source_column}->${fk.target_schema}.${fk.target_table}.${fk.target_column}`;
    if (seenEdges.has(dedupeKey)) return;
    seenEdges.add(dedupeKey);

    const fromColId = sourceNode.colIdByName.get(fk.source_column);
    const toColId = targetNode.colIdByName.get(fk.target_column);
    const isOneToOne = sourceNode.uniqueCols.has(fk.source_column);

    edges.push({
      id: `edge-${stamp}-${idx}`,
      source: targetNode.id,
      target: sourceNode.id,
      sourceHandle: toColId ? `col-${toColId}-right` : "right",
      targetHandle: fromColId ? `col-${fromColId}-left` : "left",
      type: "erRelationship",
      animated: true,
      label: isOneToOne ? "1:1" : "1:N",
      data: {
        constraintName: fk.constraint_name,
        onDelete: fk.delete_rule || "NO ACTION",
      },
    });
  });

  // Add SqlEnumNode nodes for Postgres enums, domains, and composite types
  const typeNodeLookup = new Map<string, { id: string; kind: IntrospectedCustomType["type_kind"] }>();
  let enumCount = 0;
  const typeNodes: Node[] = activeTypes.map((ct, idx) => {
    if (ct.type_kind === "enum") enumCount++;
    const id = `enum-${stamp}-${idx}`;
    typeNodeLookup.set(`${ct.type_schema}.${ct.type_name}`, { id, kind: ct.type_kind });
    const gridCol = idx % Math.max(2, colsPerRow);
    const gridRow = Math.ceil(activeTables.length / colsPerRow) + Math.floor(idx / Math.max(2, colsPerRow));
    return {
      id,
      type: "SqlEnumNode",
      position: { x: 80 + gridCol * 360, y: 80 + gridRow * 280 },
      data: {
        label: ct.type_name,
        name: ct.type_name,
        schema: ct.type_schema,
        typeKind: ct.type_kind,
        values: normalizeTypeValues(ct.values),
      },
    };
  });

  // Link custom type nodes to table columns that reference them (including array forms like _role)
  const seenTypeEdges = new Set<string>();
  activeTables.forEach((table) => {
    const tableNode = nodeLookup.get(key(table.table_schema, table.table_name));
    if (!tableNode) return;
    const tableCols = columnsByTable.get(key(table.table_schema, table.table_name)) ?? [];
    tableCols.forEach((col) => {
      if (!col.udt_name) return;
      const baseUdt = col.udt_name.replace(/^_/, "");
      const udtSchema = col.udt_schema || table.table_schema;
      const typeNode = typeNodeLookup.get(`${udtSchema}.${baseUdt}`);
      if (!typeNode) return;
      const targetColId = tableNode.colIdByName.get(col.column_name);
      const dedupeKey = `${typeNode.id}->${tableNode.id}.${targetColId ?? col.column_name}`;
      if (seenTypeEdges.has(dedupeKey)) return;
      seenTypeEdges.add(dedupeKey);
      edges.push({
        id: `type-edge-${stamp}-${seenTypeEdges.size}`,
        source: typeNode.id,
        target: tableNode.id,
        sourceHandle: "right",
        targetHandle: targetColId ? `col-${targetColId}-left` : "left",
        type: "erRelationship",
        animated: false,
        label: typeNode.kind.toUpperCase(),
        style: { strokeDasharray: "5 4" },
      });
    });
  });

  // Add SqlPolicyNode nodes for Postgres RLS policies from pg_policies
  const baseRows = Math.ceil(activeTables.length / colsPerRow) + Math.ceil(typeNodes.length / Math.max(2, colsPerRow));
  const policyNodes: Node[] = activePolicies.map((pol, idx) => {
    const id = `policy-${stamp}-${idx}`;
    const roleList = Array.isArray(pol.roles)
      ? pol.roles.join(", ")
      : typeof pol.roles === "string"
        ? pol.roles.replace(/^\{|\}$/g, "")
        : "public";
    const gridCol = idx % Math.max(2, colsPerRow);
    const gridRow = baseRows + Math.floor(idx / Math.max(2, colsPerRow));
    const tableNode = nodeLookup.get(key(pol.schemaname, pol.tablename));
    if (tableNode) {
      edges.push({
        id: `policy-edge-${stamp}-${idx}`,
        source: id,
        target: tableNode.id,
        sourceHandle: "right",
        targetHandle: "left",
        type: "erRelationship",
        animated: false,
        label: "RLS",
        style: { strokeDasharray: "4 4" },
      });
    }
    return {
      id,
      type: "SqlPolicyNode",
      position: { x: 80 + gridCol * 360, y: 80 + gridRow * 260 },
      data: {
        label: pol.policyname,
        name: pol.policyname,
        tableName: pol.tablename,
        command: (pol.cmd || "ALL").toUpperCase(),
        role: roleList || "public",
        usingExpr: pol.qual || "true",
        checkExpr: pol.with_check || "",
      },
    };
  });

  return {
    schemas,
    nodes: [...nodes, ...typeNodes, ...policyNodes],
    edges,
    tableCount: nodes.length,
    edgeCount: edges.length,
    columnCount: totalColumns,
    enumCount,
    customTypeCount: typeNodes.length,
    policyCount: policyNodes.length,
  };
}
