import type { SchemaEdge, SchemaNode } from "@/types/AgentTypes";
import type { Viewport } from "@xyflow/react";

export interface ArchFlowColumn {
  id: string;
  name: string;
  type: string;
  isPrimaryKey: boolean;
  isForeignKey: boolean;
  isUnique: boolean;
  isNullable: boolean;
  isIndexed: boolean;
  defaultValue: string;
  references: string;
}

export type ArchFlowEdge = Pick<SchemaEdge, "id" | "source" | "target" | "sourceHandle" | "targetHandle"> & (
  | { type: "crowsfoot"; label: string; data: {
      kind: "relationship";
      cardinality: string;
      sourceCardinality: "one" | "many";
      targetCardinality: "one" | "many";
    } }
  | { type: "type" | "index" | "view"; label: "TYPE" | "INDEX" | "VIEW"; data: { kind: "type" | "index" | "view" } }
);

export interface ArchFlowDocument {
  type: "archflow";
  version: 1;
  projectName: string;
  schemaType: "postgresql" | "mysql" | "sqlite" | "nosql" | "sql";
  shareUrl: string;
  studioUrl: string;
  exportedAt: string;
  viewport: Viewport;
  nodes: SchemaNode[];
  edges: ArchFlowEdge[];
}
