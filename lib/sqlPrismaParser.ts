/**
 * Pure parser converting SQL DDL (CREATE TABLE) or Prisma schema (model)
 * into React Flow SqlTableNode nodes and ER relationship edges.
 */

import type { Edge, Node } from "@xyflow/react";

export type ImportFormat = "sql" | "prisma" | "unknown";

interface ParsedColumn {
  id: string;
  name: string;
  type: string;
  isPk: boolean;
  isFk: boolean;
  isUnique: boolean;
  isNullable: boolean;
}

interface ParsedRelation {
  fromTable: string;
  fromColumn: string;
  toTable: string;
  toColumn: string;
}

interface ParsedTable {
  name: string;
  schema: string;
  columns: ParsedColumn[];
}

export interface ParsedSchemaResult {
  format: ImportFormat;
  nodes: Node[];
  edges: Edge[];
  tableCount: number;
  edgeCount: number;
}

const PRISMA_TYPES: Record<string, string> = {
  String: "VARCHAR(255)",
  Int: "INT",
  BigInt: "BIGINT",
  Float: "DOUBLE PRECISION",
  Decimal: "NUMERIC",
  Boolean: "BOOLEAN",
  DateTime: "TIMESTAMP",
  Json: "JSONB",
  Bytes: "BYTEA",
};

function stripIdent(raw: string): string {
  return raw.trim().replace(/^[`"[]|[`"\]]$/g, "");
}

function splitTopLevelCommas(body: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let current = "";
  for (const ch of body) {
    if (ch === "(") depth++;
    else if (ch === ")") depth = Math.max(0, depth - 1);
    if (ch === "," && depth === 0) {
      if (current.trim()) parts.push(current.trim());
      current = "";
    } else {
      current += ch;
    }
  }
  if (current.trim()) parts.push(current.trim());
  return parts;
}

function parseSqlDdl(input: string): { tables: ParsedTable[]; relations: ParsedRelation[] } {
  const tables: ParsedTable[] = [];
  const relations: ParsedRelation[] = [];
  const cleaned = input.replace(/--[^\n]*/g, "").replace(/\/\*[\s\S]*?\*\//g, "");

  const createRegex =
    /CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?([`"\w.[\]]+)\s*\(/gi;
  let match: RegExpExecArray | null;

  while ((match = createRegex.exec(cleaned)) !== null) {
    const rawName = match[1];
    const openIdx = match.index + match[0].length - 1;
    let depth = 0;
    let closeIdx = -1;
    for (let i = openIdx; i < cleaned.length; i++) {
      if (cleaned[i] === "(") depth++;
      else if (cleaned[i] === ")") {
        depth--;
        if (depth === 0) {
          closeIdx = i;
          break;
        }
      }
    }
    if (closeIdx === -1) continue;

    const nameParts = rawName.split(".").map(stripIdent);
    const schema = nameParts.length > 1 ? nameParts[0] : "public";
    const tableName = nameParts[nameParts.length - 1];
    const body = cleaned.slice(openIdx + 1, closeIdx);
    const items = splitTopLevelCommas(body);
    const columns: ParsedColumn[] = [];
    const pkCols = new Set<string>();
    const fkCols = new Set<string>();

    for (const item of items) {
      const upper = item.toUpperCase();

      // Table-level PRIMARY KEY (col1, col2)
      const pkMatch = upper.match(/^(?:CONSTRAINT\s+\S+\s+)?PRIMARY\s+KEY\s*\(([^)]+)\)/);
      if (pkMatch) {
        pkMatch[1].split(",").forEach((c) => pkCols.add(stripIdent(c).toLowerCase()));
        continue;
      }

      // Table-level FOREIGN KEY (col) REFERENCES target(targetCol)
      const fkMatch = item.match(
        /^(?:CONSTRAINT\s+\S+\s+)?FOREIGN\s+KEY\s*\(([^)]+)\)\s*REFERENCES\s+([`"\w.[\]]+)\s*\(([^)]+)\)/i
      );
      if (fkMatch) {
        const fromColumn = stripIdent(fkMatch[1].split(",")[0]);
        const targetParts = fkMatch[2].split(".").map(stripIdent);
        const toTable = targetParts[targetParts.length - 1];
        const toColumn = stripIdent(fkMatch[3].split(",")[0]);
        fkCols.add(fromColumn.toLowerCase());
        relations.push({ fromTable: tableName, fromColumn, toTable, toColumn });
        continue;
      }

      // Skip other table-level constraints
      if (/^(?:CONSTRAINT|UNIQUE|CHECK|INDEX|KEY)\b/i.test(item)) continue;

      const colMatch = item.match(/^([`"\w[\]]+)\s+([A-Za-z][\w]*(?:\s*\([^)]*\))?)/);
      if (!colMatch) continue;

      const colName = stripIdent(colMatch[1]);
      const colType = colMatch[2].trim().toUpperCase();
      const isPk = /\bPRIMARY\s+KEY\b/i.test(item);
      const isUnique = /\bUNIQUE\b/i.test(item);
      const isNullable = !/\bNOT\s+NULL\b/i.test(item) && !isPk;
      const inlineRef = item.match(/REFERENCES\s+([`"\w.[\]]+)\s*\(([^)]+)\)/i);
      const isFk = Boolean(inlineRef);

      if (inlineRef) {
        const targetParts = inlineRef[1].split(".").map(stripIdent);
        relations.push({
          fromTable: tableName,
          fromColumn: colName,
          toTable: targetParts[targetParts.length - 1],
          toColumn: stripIdent(inlineRef[2]),
        });
      }

      columns.push({
        id: `col-${columns.length + 1}`,
        name: colName,
        type: colType,
        isPk,
        isFk,
        isUnique,
        isNullable,
      });
    }

    for (const col of columns) {
      if (pkCols.has(col.name.toLowerCase())) {
        col.isPk = true;
        col.isNullable = false;
      }
      if (fkCols.has(col.name.toLowerCase())) {
        col.isFk = true;
      }
    }

    tables.push({ name: tableName, schema, columns });
  }

  return { tables, relations };
}

function parsePrismaSchema(input: string): { tables: ParsedTable[]; relations: ParsedRelation[] } {
  const tables: ParsedTable[] = [];
  const relations: ParsedRelation[] = [];
  const modelNames = new Set<string>();

  const modelRegex = /model\s+(\w+)\s*\{([\s\S]*?)\}/g;
  const rawModels: Array<{ name: string; body: string }> = [];
  let match: RegExpExecArray | null;
  while ((match = modelRegex.exec(input)) !== null) {
    modelNames.add(match[1]);
    rawModels.push({ name: match[1], body: match[2] });
  }

  for (const model of rawModels) {
    const columns: ParsedColumn[] = [];
    const fkCols = new Set<string>();
    const pkCols = new Set<string>();

    const lines = model.body.split("\n").map((l) => l.replace(/\/\/.*$/, "").trim()).filter(Boolean);
    for (const line of lines) {
      if (line.startsWith("@@id")) {
        const m = line.match(/\[([^\]]+)\]/);
        if (m) m[1].split(",").forEach((c) => pkCols.add(c.trim().toLowerCase()));
        continue;
      }
      if (line.startsWith("@@")) continue;

      const fieldMatch = line.match(/^(\w+)\s+(\w+)(\?|\[\])?(.*)$/);
      if (!fieldMatch) continue;

      const [, fieldName, rawType, modifier = "", attrs = ""] = fieldMatch;

      // Relation field pointing to another model
      if (modelNames.has(rawType)) {
        const rel = attrs.match(/@relation\([^)]*fields:\s*\[([^\]]+)\][^)]*references:\s*\[([^\]]+)\]/);
        if (rel) {
          const fromColumn = rel[1].split(",")[0].trim();
          const toColumn = rel[2].split(",")[0].trim();
          fkCols.add(fromColumn.toLowerCase());
          relations.push({ fromTable: model.name, fromColumn, toTable: rawType, toColumn });
        }
        continue;
      }

      const sqlType = PRISMA_TYPES[rawType] ?? rawType.toUpperCase();
      const isPk = /@id\b/.test(attrs);
      const isUnique = /@unique\b/.test(attrs);
      const isNullable = modifier === "?" && !isPk;

      columns.push({
        id: `col-${columns.length + 1}`,
        name: fieldName,
        type: modifier === "[]" ? `${sqlType}[]` : sqlType,
        isPk,
        isFk: false,
        isUnique,
        isNullable,
      });
    }

    for (const col of columns) {
      if (pkCols.has(col.name.toLowerCase())) {
        col.isPk = true;
        col.isNullable = false;
      }
      if (fkCols.has(col.name.toLowerCase())) {
        col.isFk = true;
      }
    }

    tables.push({ name: model.name, schema: "public", columns });
  }

  return { tables, relations };
}

export function parseSqlOrPrismaToReactFlow(input: string): ParsedSchemaResult {
  const trimmed = input.trim();
  const format: ImportFormat = /\bmodel\s+\w+\s*\{/.test(trimmed)
    ? "prisma"
    : /\bCREATE\s+TABLE\b/i.test(trimmed)
      ? "sql"
      : "unknown";

  if (format === "unknown") {
    return { format, nodes: [], edges: [], tableCount: 0, edgeCount: 0 };
  }

  const { tables, relations } =
    format === "prisma" ? parsePrismaSchema(trimmed) : parseSqlDdl(trimmed);

  const stamp = Date.now();
  const colsPerRow = Math.max(2, Math.ceil(Math.sqrt(tables.length)));
  const nodeByTable = new Map<string, { id: string; table: ParsedTable }>();

  const nodes: Node[] = tables.map((table, idx) => {
    const id = `table-${stamp}-${idx}`;
    nodeByTable.set(table.name.toLowerCase(), { id, table });
    const col = idx % colsPerRow;
    const row = Math.floor(idx / colsPerRow);
    return {
      id,
      type: "SqlTableNode",
      position: { x: 80 + col * 360, y: 80 + row * 280 },
      data: {
        label: table.name,
        name: table.name,
        schema: table.schema,
        columns: table.columns,
      },
    };
  });

  const edges: Edge[] = [];
  relations.forEach((rel, idx) => {
    const from = nodeByTable.get(rel.fromTable.toLowerCase());
    const to = nodeByTable.get(rel.toTable.toLowerCase());
    if (!from || !to) return;

    const fromCol = from.table.columns.find(
      (c) => c.name.toLowerCase() === rel.fromColumn.toLowerCase()
    );
    const toCol = to.table.columns.find(
      (c) => c.name.toLowerCase() === rel.toColumn.toLowerCase()
    );

    edges.push({
      id: `edge-${stamp}-${idx}`,
      source: to.id,
      target: from.id,
      sourceHandle: toCol ? `col-${toCol.id}-right` : "right",
      targetHandle: fromCol ? `col-${fromCol.id}-left` : "left",
      type: "erRelationship",
      animated: true,
      label: "1:N",
    });
  });

  return {
    format,
    nodes,
    edges,
    tableCount: nodes.length,
    edgeCount: edges.length,
  };
}
