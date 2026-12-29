/**
 * Stateless MongoDB connection URL validation, schema/type inference from
 * sample documents + optional $jsonSchema validator, and React Flow graph builder
 * for NoSQL document canvases (NosqlCollectionNode).
 */

import type { Edge, Node } from "@xyflow/react";

export interface MongoFieldMeta {
  name: string;
  type: string;
  required: boolean;
}

export interface IntrospectedMongoCollection {
  name: string;
  isCapped?: boolean;
  indexesCount?: number;
  sampleDocs?: Record<string, unknown>[];
  validatorSchema?: Record<string, unknown> | null;
}

export interface IntrospectedMongoView {
  name: string;
  viewOn?: string;
  stages: string[];
}

export interface MongoGraphResult {
  database: string;
  nodes: Node[];
  edges: Edge[];
  collectionCount: number;
  fieldCount: number;
  edgeCount: number;
  enumCount: number;
  customTypeCount: number;
  pipelineCount: number;
}

type UrlValidationResult =
  | { ok: true; url: string; host: string; database: string }
  | { ok: false; error: string };

const PRIVATE_IPV4 =
  /^(?:10\.\d{1,3}\.\d{1,3}\.\d{1,3}|127\.\d{1,3}\.\d{1,3}\.\d{1,3}|169\.254\.\d{1,3}\.\d{1,3}|192\.168\.\d{1,3}\.\d{1,3}|172\.(?:1[6-9]|2\d|3[0-1])\.\d{1,3}\.\d{1,3}|0\.0\.0\.0)$/;

function isBlockedHost(rawHost: string): boolean {
  const host = rawHost.toLowerCase().replace(/:\d+$/, "");
  return (
    !host ||
    host === "localhost" ||
    host === "::1" ||
    host === "[::1]" ||
    host.endsWith(".local") ||
    PRIVATE_IPV4.test(host)
  );
}

export function validateMongoConnectionUrl(raw: string): UrlValidationResult {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { ok: false, error: "Enter a MongoDB connection string." };
  }

  if (!trimmed.startsWith("mongodb://") && !trimmed.startsWith("mongodb+srv://")) {
    return {
      ok: false,
      error: "Connection string must start with mongodb:// or mongodb+srv://.",
    };
  }

  const schemeEnd = trimmed.indexOf("://") + 3;
  const rest = trimmed.slice(schemeEnd);
  const slashIdx = rest.indexOf("/");
  if (slashIdx === -1) {
    return { ok: false, error: "Connection string is missing a database name." };
  }

  const authority = rest.slice(0, slashIdx);
  const afterSlash = rest.slice(slashIdx + 1);
  const database = afterSlash.split("?")[0]?.trim() || "";
  if (!database) {
    return { ok: false, error: "Connection string is missing a database name." };
  }

  const hostSection = authority.includes("@")
    ? authority.slice(authority.lastIndexOf("@") + 1)
    : authority;
  const hosts = hostSection.split(",").map((h) => h.trim()).filter(Boolean);
  if (hosts.length === 0) {
    return { ok: false, error: "Connection string is missing a hostname." };
  }

  for (const h of hosts) {
    if (isBlockedHost(h)) {
      return { ok: false, error: "Private or local database hosts are not allowed." };
    }
  }

  const queryPart = afterSlash.includes("?") ? afterSlash.slice(afterSlash.indexOf("?") + 1) : "";
  const params = new URLSearchParams(queryPart);
  for (const [rawKey, rawVal] of params.entries()) {
    const k = rawKey.toLowerCase();
    const v = rawVal.toLowerCase();
    if (
      ((k === "tls" || k === "ssl") && v === "false") ||
      ((k === "tlsinsecure" ||
        k === "tlsallowinvalidcertificates" ||
        k === "tlsallowinvalidhostnames") &&
        v === "true")
    ) {
      return { ok: false, error: "Insecure TLS options (tls=false / tlsInsecure=true) are not allowed." };
    }
  }

  return { ok: true, url: trimmed, host: hosts[0], database };
}

export function inferBsonType(value: unknown): string {
  if (value === null || value === undefined) return "Null";
  if (typeof value === "string") return "String";
  if (typeof value === "boolean") return "Boolean";
  if (typeof value === "number") return Number.isInteger(value) ? "Int" : "Double";
  if (value instanceof Date) return "Date";
  if (Array.isArray(value)) return "Array";
  if (typeof value === "object") {
    const obj = value as { _bsontype?: string; constructor?: { name?: string } };
    const bsonType = obj._bsontype || obj.constructor?.name;
    if (bsonType === "ObjectId" || bsonType === "ObjectID") return "ObjectId";
    if (bsonType === "Decimal128") return "Decimal128";
    if (bsonType === "Long") return "Long";
    if (bsonType === "Binary" || bsonType === "Buffer") return "Binary";
    if (bsonType === "Timestamp") return "Timestamp";
    return "Object";
  }
  return "String";
}

function mapValidatorBsonType(raw: unknown): string {
  const first = Array.isArray(raw) ? raw[0] : raw;
  const t = String(first || "mixed").toLowerCase();
  const map: Record<string, string> = {
    objectid: "ObjectId",
    string: "String",
    bool: "Boolean",
    int: "Int",
    long: "Long",
    double: "Double",
    decimal: "Decimal128",
    date: "Date",
    array: "Array",
    object: "Object",
    bindata: "Binary",
    number: "Number",
  };
  return map[t] || t.charAt(0).toUpperCase() + t.slice(1);
}

export function inferFieldsFromCollection(
  sampleDocs: Record<string, unknown>[] = [],
  validatorSchema?: Record<string, unknown> | null
): MongoFieldMeta[] {
  const fieldMap = new Map<string, { types: Set<string>; count: number; declaredRequired: boolean }>();

  const props = (validatorSchema?.properties || {}) as Record<string, Record<string, unknown>>;
  const requiredList = Array.isArray(validatorSchema?.required)
    ? (validatorSchema.required as string[])
    : [];
  const requiredSet = new Set(requiredList.map(String));

  for (const [name, def] of Object.entries(props)) {
    const types = new Set<string>();
    if (def?.bsonType) {
      types.add(mapValidatorBsonType(def.bsonType));
    } else if (def?.type) {
      types.add(mapValidatorBsonType(def.type));
    }
    fieldMap.set(name, {
      types,
      count: 0,
      declaredRequired: requiredSet.has(name),
    });
  }

  for (const doc of sampleDocs) {
    if (!doc || typeof doc !== "object") continue;
    for (const [name, val] of Object.entries(doc)) {
      const entry = fieldMap.get(name) ?? {
        types: new Set<string>(),
        count: 0,
        declaredRequired: requiredSet.has(name),
      };
      entry.types.add(inferBsonType(val));
      entry.count += 1;
      fieldMap.set(name, entry);
    }
  }

  const totalDocs = sampleDocs.length;
  const fields: MongoFieldMeta[] = [];

  for (const [name, entry] of fieldMap.entries()) {
    const nonNull = Array.from(entry.types).filter((t) => t !== "Null");
    const typeLabel = nonNull.length > 0 ? nonNull.join(" | ") : "Mixed";
    const required =
      name === "_id" ||
      entry.declaredRequired ||
      (totalDocs > 0 && entry.count === totalDocs && !entry.types.has("Null"));

    fields.push({ name, type: typeLabel, required });
  }

  // Keep _id pinned first when present
  fields.sort((a, b) => {
    if (a.name === "_id") return -1;
    if (b.name === "_id") return 1;
    return a.name.localeCompare(b.name);
  });

  if (fields.length === 0) {
    fields.push({ name: "_id", type: "ObjectId", required: true });
  }

  return fields;
}

const USER_COLLECTION_ALIASES = ["users", "user", "auths", "auth", "accounts", "account", "members", "member", "profiles", "profile"];

function lookupCollection(baseRaw: string, nameMap: Map<string, string>): string | null {
  const base = baseRaw.toLowerCase().replace(/[^a-z0-9_]/g, "");
  if (!base) return null;
  const compact = base.replace(/_/g, "");
  const candidates = [
    base,
    `${base}s`,
    `${base}es`,
    base.endsWith("y") ? `${base.slice(0, -1)}ies` : "",
    base.endsWith("s") ? base.slice(0, -1) : "",
    base.endsWith("ies") ? `${base.slice(0, -3)}y` : "",
    compact,
    `${compact}s`,
    `${compact}es`,
    compact.endsWith("y") ? `${compact.slice(0, -1)}ies` : "",
    compact.endsWith("s") ? compact.slice(0, -1) : "",
  ];
  for (const c of candidates) {
    if (c && nameMap.has(c)) return nameMap.get(c)!;
  }
  // Fall back to common user/auth collection names when a DB names its user model "auths", "accounts", etc.
  if (["user", "owner", "author", "customer", "buyer", "seller", "creator", "member", "account"].includes(compact)) {
    for (const alias of USER_COLLECTION_ALIASES) {
      if (nameMap.has(alias)) return nameMap.get(alias)!;
    }
  }
  return null;
}

function matchTargetCollection(
  fieldName: string,
  fieldType: string,
  nameMap: Map<string, string>
): string | null {
  const lower = fieldName.toLowerCase();
  if (lower === "_id" || lower === "id") return null;

  const hasIdSuffix =
    lower.endsWith("_id") ||
    lower.endsWith("_ids") ||
    (lower.length > 2 && lower.endsWith("id") && /[a-z0-9]id$/i.test(fieldName)) ||
    (lower.length > 3 && lower.endsWith("ids") && /[a-z0-9]ids$/i.test(fieldName));

  // Explicit *Id / *_id / *Ids / *_ids fields can reference another collection even as String or Array
  if (hasIdSuffix) {
    const base = lower.replace(/_?ids?$/, "");
    const found = lookupCollection(base, nameMap);
    if (found) return found;
  }

  // Bare field names (e.g. `user`, `category`, `products`) match when typed as ObjectId or Array
  if (fieldType.includes("ObjectId") || fieldType.includes("Array")) {
    return lookupCollection(lower, nameMap);
  }

  return null;
}

function collectNestedRefFields(
  sampleDocs: Record<string, unknown>[] = []
): Array<{ fieldName: string; fieldType: string; parentField: string }> {
  const refs: Array<{ fieldName: string; fieldType: string; parentField: string }> = [];
  const seen = new Set<string>();
  const record = (parentField: string, key: string, val: unknown) => {
    const type = inferBsonType(val);
    if (type !== "ObjectId" && type !== "String" && type !== "Array") return;
    const dedupe = `${parentField}.${key}:${type}`;
    if (seen.has(dedupe)) return;
    seen.add(dedupe);
    refs.push({ fieldName: key, fieldType: type, parentField });
  };

  for (const doc of sampleDocs) {
    if (!doc || typeof doc !== "object") continue;
    for (const [key, val] of Object.entries(doc)) {
      if (Array.isArray(val)) {
        for (const item of val.slice(0, 5)) {
          if (item && typeof item === "object" && !Array.isArray(item)) {
            for (const [subKey, subVal] of Object.entries(item as Record<string, unknown>)) {
              record(key, subKey, subVal);
            }
          }
        }
      } else if (val && typeof val === "object" && inferBsonType(val) === "Object") {
        for (const [subKey, subVal] of Object.entries(val as Record<string, unknown>)) {
          record(key, subKey, subVal);
        }
      }
    }
  }
  return refs;
}

const ENUM_FIELD_HINT =
  /(?:status|role|state|type|kind|method|mode|tier|plan|level|priority|gender|currency|channel|provider|source|stage|category)$/i;

interface ExtractedMongoType {
  name: string;
  typeKind: "enum" | "composite";
  values: string[];
  targetFieldName: string;
}

function extractMongoCustomTypes(
  colName: string,
  sampleDocs: Record<string, unknown>[] = [],
  validatorSchema?: Record<string, unknown> | null
): ExtractedMongoType[] {
  const result: ExtractedMongoType[] = [];
  const seenFields = new Set<string>();

  // 1. Explicit $jsonSchema validator enums & embedded objects
  const props = (validatorSchema?.properties || {}) as Record<string, Record<string, unknown>>;
  for (const [fieldName, def] of Object.entries(props)) {
    if (!def || typeof def !== "object") continue;
    const enumVals = Array.isArray(def.enum)
      ? def.enum.filter((v) => v !== null && v !== undefined).map(String)
      : Array.isArray((def.items as Record<string, unknown> | undefined)?.enum)
        ? ((def.items as Record<string, unknown>).enum as unknown[])
            .filter((v) => v !== null && v !== undefined)
            .map(String)
        : null;

    if (enumVals && enumVals.length > 0) {
      seenFields.add(fieldName);
      result.push({
        name: `${colName}_${fieldName}`,
        typeKind: "enum",
        values: Array.from(new Set(enumVals)),
        targetFieldName: fieldName,
      });
      continue;
    }

    const nestedProps = def.properties as Record<string, Record<string, unknown>> | undefined;
    if (nestedProps && Object.keys(nestedProps).length > 0) {
      seenFields.add(fieldName);
      result.push({
        name: `${colName}_${fieldName}`,
        typeKind: "composite",
        values: Object.entries(nestedProps).map(
          ([k, v]) => `${k}: ${mapValidatorBsonType(v?.bsonType ?? v?.type)}`
        ),
        targetFieldName: fieldName,
      });
    }
  }

  // 2. Infer enum-like string fields & embedded object shapes from sample documents
  if (sampleDocs.length === 0) return result;
  const valuesByField = new Map<string, Set<string>>();
  const countByField = new Map<string, number>();
  const objectShapeByField = new Map<string, Map<string, Set<string>>>();

  for (const doc of sampleDocs) {
    if (!doc || typeof doc !== "object") continue;
    for (const [fieldName, val] of Object.entries(doc)) {
      if (fieldName === "_id" || seenFields.has(fieldName)) continue;

      if (typeof val === "string") {
        const trimmed = val.trim();
        if (!trimmed || trimmed.length > 32) continue;
        const set = valuesByField.get(fieldName) ?? new Set<string>();
        set.add(trimmed);
        valuesByField.set(fieldName, set);
        countByField.set(fieldName, (countByField.get(fieldName) ?? 0) + 1);
      } else if (val && typeof val === "object" && inferBsonType(val) === "Object") {
        const shape = objectShapeByField.get(fieldName) ?? new Map<string, Set<string>>();
        for (const [subKey, subVal] of Object.entries(val as Record<string, unknown>)) {
          const types = shape.get(subKey) ?? new Set<string>();
          types.add(inferBsonType(subVal));
          shape.set(subKey, types);
        }
        objectShapeByField.set(fieldName, shape);
      }
    }
  }

  for (const [fieldName, vals] of valuesByField.entries()) {
    const count = countByField.get(fieldName) ?? 0;
    const isEnumHint = ENUM_FIELD_HINT.test(fieldName);
    const looksRepeated = sampleDocs.length >= 2 && count >= 2 && vals.size <= Math.min(8, Math.ceil(count * 0.6));
    if ((isEnumHint && vals.size <= 12) || looksRepeated) {
      result.push({
        name: `${colName}_${fieldName}`,
        typeKind: "enum",
        values: Array.from(vals).sort(),
        targetFieldName: fieldName,
      });
    }
  }

  for (const [fieldName, shape] of objectShapeByField.entries()) {
    if (shape.size === 0) continue;
    result.push({
      name: `${colName}_${fieldName}`,
      typeKind: "composite",
      values: Array.from(shape.entries()).map(([k, types]) => `${k}: ${Array.from(types).join(" | ")}`),
      targetFieldName: fieldName,
    });
  }

  return result;
}

export function buildMongoGraph(
  database: string,
  collections: IntrospectedMongoCollection[],
  views: IntrospectedMongoView[] = []
): MongoGraphResult {
  const stamp = Date.now();
  const colsPerRow = Math.max(2, Math.ceil(Math.sqrt(Math.max(1, collections.length))));
  const nodeByName = new Map<
    string,
    { id: string; fields: MongoFieldMeta[]; sampleDocs: Record<string, unknown>[] }
  >();
  const lookupMap = new Map<string, string>();
  let totalFields = 0;

  const nodes: Node[] = collections.map((col, idx) => {
    const id = `collection-${stamp}-${idx}`;
    const fields = inferFieldsFromCollection(col.sampleDocs, col.validatorSchema);
    totalFields += fields.length;
    nodeByName.set(col.name, { id, fields, sampleDocs: col.sampleDocs ?? [] });
    const lowerName = col.name.toLowerCase();
    lookupMap.set(lowerName, col.name);
    lookupMap.set(lowerName.replace(/_/g, ""), col.name);

    const gridCol = idx % colsPerRow;
    const gridRow = Math.floor(idx / colsPerRow);

    return {
      id,
      type: "NosqlCollectionNode",
      position: { x: 80 + gridCol * 360, y: 80 + gridRow * 280 },
      data: {
        label: col.name,
        name: col.name,
        database,
        isCapped: Boolean(col.isCapped),
        indexesCount: col.indexesCount ?? 0,
        fields,
      },
    };
  });

  // Infer reference edges from top-level fields and nested subdocument/array fields
  const edges: Edge[] = [];
  const seen = new Set<string>();
  const addRefEdge = (
    sourceColName: string,
    sourceInfo: { id: string },
    targetName: string,
    targetFieldName: string,
    label: string,
    cardinality: "1:N" | "N:M"
  ) => {
    if (targetName === sourceColName) return;
    const targetInfo = nodeByName.get(targetName);
    if (!targetInfo) return;
    const dedupeKey = `${targetInfo.id}->${sourceInfo.id}.${label}`;
    if (seen.has(dedupeKey)) return;
    seen.add(dedupeKey);

    const hasTargetId = targetInfo.fields.some((f) => f.name === "_id");
    edges.push({
      id: `edge-${stamp}-${seen.size}`,
      source: targetInfo.id,
      target: sourceInfo.id,
      sourceHandle: hasTargetId ? "field-_id-right" : "right",
      targetHandle: `field-${targetFieldName}-left`,
      type: "erRelationship",
      animated: true,
      label,
      style: { strokeDasharray: "5 4" },
      data: {
        cardinality,
        sourceRelation: cardinality === "N:M" ? "N" : "1",
        targetRelation: "N",
        sourceColumn: hasTargetId ? "_id" : undefined,
        targetColumn: targetFieldName,
        label,
      },
    });
  };

  for (const [colName, sourceInfo] of nodeByName.entries()) {
    for (const field of sourceInfo.fields) {
      const targetName = matchTargetCollection(field.name, field.type, lookupMap);
      if (!targetName) continue;
      const isMany = field.type.includes("Array") || field.name.toLowerCase().endsWith("ids");
      addRefEdge(colName, sourceInfo, targetName, field.name, field.name, isMany ? "N:M" : "1:N");
    }

    for (const nested of collectNestedRefFields(sourceInfo.sampleDocs)) {
      const targetName = matchTargetCollection(nested.fieldName, nested.fieldType, lookupMap);
      if (!targetName) continue;
      const label = `${nested.parentField}.${nested.fieldName}`;
      addRefEdge(colName, sourceInfo, targetName, nested.parentField, label, "N:M");
    }
  }

  // Add SqlEnumNode nodes for MongoDB enums ($jsonSchema + inferred) & embedded object shapes
  const typeNodes: Node[] = [];
  let enumCount = 0;
  for (const col of collections) {
    const sourceInfo = nodeByName.get(col.name);
    if (!sourceInfo) continue;
    const extracted = extractMongoCustomTypes(col.name, col.sampleDocs, col.validatorSchema);
    for (const ct of extracted) {
      if (ct.typeKind === "enum") enumCount++;
      const typeIdx = typeNodes.length;
      const typeNodeId = `enum-${stamp}-${typeIdx}`;
      const gridCol = typeIdx % colsPerRow;
      const gridRow =
        Math.ceil(collections.length / colsPerRow) + Math.floor(typeIdx / colsPerRow);

      typeNodes.push({
        id: typeNodeId,
        type: "SqlEnumNode",
        position: { x: 80 + gridCol * 360, y: 80 + gridRow * 280 },
        data: {
          label: ct.name,
          name: ct.name,
          schema: database,
          typeKind: ct.typeKind,
          values: ct.values,
        },
      });

      const edgeLabel = ct.typeKind === "enum" ? "ENUM" : "TYPE";
      edges.push({
        id: `type-edge-${stamp}-${typeIdx}`,
        source: typeNodeId,
        target: sourceInfo.id,
        sourceHandle: "right",
        targetHandle: `field-${ct.targetFieldName}-left`,
        type: "erRelationship",
        animated: false,
        label: edgeLabel,
        style: { strokeDasharray: "5 4" },
        data: {
          cardinality: "1:N",
          label: edgeLabel,
          targetColumn: ct.targetFieldName,
        },
      });
    }
  }

  // Add NosqlPipelineNode nodes for MongoDB views (exposes stage operator names only, never literal values)
  const pipelineBaseRow =
    Math.ceil(collections.length / colsPerRow) + Math.ceil(typeNodes.length / colsPerRow);
  const pipelineNodes: Node[] = views.map((view, idx) => {
    const id = `pipeline-${stamp}-${idx}`;
    const gridCol = idx % colsPerRow;
    const gridRow = pipelineBaseRow + Math.floor(idx / colsPerRow);
    const targetInfo = view.viewOn ? nodeByName.get(view.viewOn) : undefined;
    if (targetInfo) {
      edges.push({
        id: `pipeline-edge-${stamp}-${idx}`,
        source: targetInfo.id,
        target: id,
        sourceHandle: "right",
        targetHandle: "left",
        type: "erRelationship",
        animated: false,
        label: "PIPELINE",
        style: { strokeDasharray: "4 4" },
      });
    }
    return {
      id,
      type: "NosqlPipelineNode",
      position: { x: 80 + gridCol * 360, y: 80 + gridRow * 260 },
      data: {
        label: view.name,
        name: view.name,
        collectionName: view.viewOn || "collection",
        stages: view.stages.length > 0 ? view.stages : ["$match"],
      },
    };
  });

  return {
    database,
    nodes: [...nodes, ...typeNodes, ...pipelineNodes],
    edges,
    collectionCount: nodes.length,
    fieldCount: totalFields,
    edgeCount: edges.length,
    enumCount,
    customTypeCount: typeNodes.length,
    pipelineCount: pipelineNodes.length,
  };
}
