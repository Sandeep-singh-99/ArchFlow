import { z } from "zod";
import type { Edge, Node } from "@xyflow/react";

export const CanvasNodeSchema = z
  .object({
    id: z.string().min(1),
    type: z.string().optional(),
    position: z
      .object({
        x: z.number(),
        y: z.number(),
      })
      .default({ x: 0, y: 0 }),
    data: z.record(z.string(), z.unknown()).default({}),
  })
  .passthrough();

export const CanvasEdgeSchema = z
  .object({
    id: z.string().min(1),
    source: z.string().min(1),
    target: z.string().min(1),
    sourceHandle: z.string().nullable().optional(),
    targetHandle: z.string().nullable().optional(),
    type: z.string().optional(),
    data: z.record(z.string(), z.unknown()).optional(),
  })
  .passthrough();

export const SchemaGraphPayloadSchema = z.object({
  nodes: z.array(CanvasNodeSchema),
  edges: z.array(CanvasEdgeSchema),
});

export function validateSchemaGraph(
  nodes: unknown,
  edges: unknown
): { nodes: Node[]; edges: Edge[] } {
  const parsed = SchemaGraphPayloadSchema.parse({ nodes, edges });
  return {
    nodes: parsed.nodes as unknown as Node[],
    edges: parsed.edges as unknown as Edge[],
  };
}
