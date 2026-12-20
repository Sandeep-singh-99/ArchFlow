import type { Edge, Node, Viewport } from "@xyflow/react";
import { Id } from "@/convex/_generated/dataModel";

export type SchemaProjectType = "sql" | "nosql";

export interface SqlColumnDef {
  id: string;
  name: string;
  type: string;
  isPk?: boolean;
  isPrimaryKey?: boolean;
  isFk?: boolean;
  isNullable?: boolean;
  isUnique?: boolean;
  defaultValue?: string;
}

export interface NosqlFieldDef {
  id?: string;
  name: string;
  type: string;
  required?: boolean;
  isArray?: boolean;
  isIndexed?: boolean;
}

export interface SqlTableNodeData extends Record<string, unknown> {
  kind?: "sql_table";
  name?: string;
  tableName?: string;
  label?: string;
  schema?: string;
  columns?: SqlColumnDef[];
  description?: string;
}

export interface NosqlCollectionNodeData extends Record<string, unknown> {
  kind?: "nosql_collection";
  name?: string;
  collectionName?: string;
  label?: string;
  fields?: NosqlFieldDef[];
  shardKey?: string;
  validationLevel?: "strict" | "moderate" | "off";
}

export interface DomainGroupNodeData extends Record<string, unknown> {
  kind?: "domain_group";
  name?: string;
  label?: string;
  color?: string;
  theme?: string;
  description?: string;
}

export type SchemaNodeData =
  | SqlTableNodeData
  | NosqlCollectionNodeData
  | DomainGroupNodeData
  | Record<string, unknown>;

export interface ErEdgeData extends Record<string, unknown> {
  cardinality?: "1:1" | "1:N" | "N:1" | "N:M" | string;
  onDelete?: "CASCADE" | "SET NULL" | "RESTRICT" | "NO ACTION" | string;
  onUpdate?: "CASCADE" | "SET NULL" | "RESTRICT" | "NO ACTION" | string;
  label?: string;
}

export type SchemaNode = Node<SchemaNodeData>;
export type SchemaEdge = Edge<ErEdgeData>;

export interface AgentConfig {
  schemaType?: SchemaProjectType | string;
  [key: string]: unknown;
}

export type Agent = {
  _id: Id<"AgentTable">;
  agentId: string;
  name: string;
  schemaType?: SchemaProjectType | string;
  config?: AgentConfig;
  published: boolean;
  userId: Id<"UserTable">;
  viewport?: Viewport;
  nodes?: SchemaNode[];
  edges?: SchemaEdge[];
  agentToolConfig?: Record<string, unknown>;
  version?: number;
  updatedAt?: number;
  _creationTime: number;
};

// Aliases for Database Schema Studio
export type DatabaseSchema = Agent;
export type DatabaseProject = Agent;
