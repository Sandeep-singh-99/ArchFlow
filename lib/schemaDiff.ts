/**
 * Pure schema diff and SQL migration generator between two sets of React Flow nodes.
 */

interface DiffColumn {
  name: string;
  type: string;
  isPk: boolean;
  isFk: boolean;
  isNullable: boolean;
  isUnique: boolean;
}

interface DiffTable {
  name: string;
  columns: Map<string, DiffColumn>;
}

interface DiffIndex {
  key: string;
  name: string;
  tableName: string;
  columns: string[];
  isUnique: boolean;
}

interface RawNode {
  id: string;
  type?: string;
  data?: Record<string, unknown>;
}

export interface TableDiff {
  tableName: string;
  addedColumns: DiffColumn[];
  removedColumns: DiffColumn[];
  changedColumns: Array<{ from: DiffColumn; to: DiffColumn }>;
}

export interface SchemaDiffResult {
  addedTables: string[];
  removedTables: string[];
  modifiedTables: TableDiff[];
  addedIndexes: DiffIndex[];
  removedIndexes: DiffIndex[];
  hasChanges: boolean;
  migrationSql: string;
}

function isSqlTable(node: RawNode): boolean {
  return node.type === "SqlTableNode" || node.type === "Table";
}

function extractTables(nodes: RawNode[]): Map<string, DiffTable> {
  const map = new Map<string, DiffTable>();
  for (const node of nodes) {
    if (!isSqlTable(node)) continue;
    const data = node.data || {};
    const name = String(data.name || data.tableName || data.label || node.id).trim();
    const cols = new Map<string, DiffColumn>();
    if (Array.isArray(data.columns)) {
      for (const item of data.columns) {
        if (typeof item === "string") {
          const [colName, colType = "TEXT"] = item.trim().split(/\s+/);
          if (colName) {
            cols.set(colName.toLowerCase(), {
              name: colName,
              type: colType,
              isPk: false,
              isFk: false,
              isNullable: true,
              isUnique: false,
            });
          }
        } else if (item && typeof item === "object") {
          const r = item as Record<string, unknown>;
          const colName = typeof r.name === "string" ? r.name.trim() : "";
          if (!colName) continue;
          cols.set(colName.toLowerCase(), {
            name: colName,
            type: typeof r.type === "string" && r.type.trim() ? r.type.trim() : "TEXT",
            isPk: Boolean(r.isPk),
            isFk: Boolean(r.isFk),
            isNullable: r.isNullable !== false,
            isUnique: Boolean(r.isUnique),
          });
        }
      }
    }
    map.set(name.toLowerCase(), { name, columns: cols });
  }
  return map;
}

function extractIndexes(nodes: RawNode[]): Map<string, DiffIndex> {
  const map = new Map<string, DiffIndex>();
  for (const node of nodes) {
    if (node.type !== "SqlIndexNode") continue;
    const data = node.data || {};
    const tableName = typeof data.tableName === "string" ? data.tableName.trim() : "";
    const columns = Array.isArray(data.columns)
      ? data.columns.filter((c): c is string => typeof c === "string" && Boolean(c.trim()))
      : [];
    if (!tableName || columns.length === 0) continue;
    const name =
      typeof data.name === "string" && data.name.trim()
        ? data.name.trim()
        : `idx_${tableName}_${columns.map((c) => c.split(/\s+/)[0]).join("_")}`.toLowerCase();
    const key = `${tableName.toLowerCase()}:${columns.map((c) => c.trim().toLowerCase()).join(",")}`;
    map.set(key, { key, name, tableName, columns, isUnique: Boolean(data.isUnique) });
  }
  return map;
}

function colDefinition(col: DiffColumn): string {
  const parts = [`"${col.name}"`, col.type];
  if (col.isPk) parts.push("PRIMARY KEY");
  if (!col.isNullable && !col.isPk) parts.push("NOT NULL");
  if (col.isUnique && !col.isPk) parts.push("UNIQUE");
  return parts.join(" ");
}

export function diffSchemas(baseNodes: RawNode[], currentNodes: RawNode[]): SchemaDiffResult {
  const baseTables = extractTables(baseNodes);
  const currentTables = extractTables(currentNodes);
  const baseIndexes = extractIndexes(baseNodes);
  const currentIndexes = extractIndexes(currentNodes);

  const addedTables: string[] = [];
  const removedTables: string[] = [];
  const modifiedTables: TableDiff[] = [];
  const statements: string[] = [];

  for (const [key, table] of currentTables) {
    if (!baseTables.has(key)) {
      addedTables.push(table.name);
      const colLines = [...table.columns.values()].map((c) => `  ${colDefinition(c)}`);
      statements.push(`CREATE TABLE "${table.name}" (\n${colLines.join(",\n")}\n);`);
    }
  }

  for (const [key, table] of baseTables) {
    if (!currentTables.has(key)) {
      removedTables.push(table.name);
      statements.push(`DROP TABLE IF EXISTS "${table.name}";`);
    }
  }

  for (const [key, cur] of currentTables) {
    const base = baseTables.get(key);
    if (!base) continue;

    const addedColumns: DiffColumn[] = [];
    const removedColumns: DiffColumn[] = [];
    const changedColumns: Array<{ from: DiffColumn; to: DiffColumn }> = [];

    for (const [colKey, col] of cur.columns) {
      const prev = base.columns.get(colKey);
      if (!prev) {
        addedColumns.push(col);
        statements.push(`ALTER TABLE "${cur.name}" ADD COLUMN ${colDefinition(col)};`);
      } else if (
        prev.type.toUpperCase() !== col.type.toUpperCase() ||
        prev.isNullable !== col.isNullable ||
        prev.isUnique !== col.isUnique ||
        prev.isPk !== col.isPk
      ) {
        changedColumns.push({ from: prev, to: col });
        if (prev.type.toUpperCase() !== col.type.toUpperCase()) {
          statements.push(`ALTER TABLE "${cur.name}" ALTER COLUMN "${col.name}" TYPE ${col.type};`);
        }
        if (prev.isNullable !== col.isNullable && !col.isPk) {
          statements.push(
            `ALTER TABLE "${cur.name}" ALTER COLUMN "${col.name}" ${col.isNullable ? "DROP" : "SET"} NOT NULL;`
          );
        }
        if (prev.isUnique !== col.isUnique && !col.isPk) {
          statements.push(
            col.isUnique
              ? `ALTER TABLE "${cur.name}" ADD CONSTRAINT "uq_${cur.name}_${col.name}" UNIQUE ("${col.name}");`
              : `ALTER TABLE "${cur.name}" DROP CONSTRAINT IF EXISTS "uq_${cur.name}_${col.name}";`
          );
        }
      }
    }

    for (const [colKey, col] of base.columns) {
      if (!cur.columns.has(colKey)) {
        removedColumns.push(col);
        statements.push(`ALTER TABLE "${cur.name}" DROP COLUMN IF EXISTS "${col.name}";`);
      }
    }

    if (addedColumns.length || removedColumns.length || changedColumns.length) {
      modifiedTables.push({ tableName: cur.name, addedColumns, removedColumns, changedColumns });
    }
  }

  const addedIndexes: DiffIndex[] = [];
  const removedIndexes: DiffIndex[] = [];

  for (const [key, idx] of currentIndexes) {
    if (!baseIndexes.has(key)) {
      addedIndexes.push(idx);
      const unique = idx.isUnique ? "UNIQUE " : "";
      statements.push(`CREATE ${unique}INDEX "${idx.name}" ON "${idx.tableName}" (${idx.columns.join(", ")});`);
    }
  }

  for (const [key, idx] of baseIndexes) {
    if (!currentIndexes.has(key)) {
      removedIndexes.push(idx);
      statements.push(`DROP INDEX IF EXISTS "${idx.name}";`);
    }
  }

  const hasChanges =
    addedTables.length > 0 ||
    removedTables.length > 0 ||
    modifiedTables.length > 0 ||
    addedIndexes.length > 0 ||
    removedIndexes.length > 0;

  return {
    addedTables,
    removedTables,
    modifiedTables,
    addedIndexes,
    removedIndexes,
    hasChanges,
    migrationSql: hasChanges ? statements.join("\n\n") : "-- No schema changes detected.",
  };
}
