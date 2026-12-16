import { createContext, useContext } from "react";
import type { Dispatch, SetStateAction } from "react";
import type { Edge, Node } from "@xyflow/react";

export interface WorkflowContextValue {
  addedNodes: Node[];
  setAddedNodes: Dispatch<SetStateAction<Node[]>>;
  nodeEdges: Edge[];
  setNodeEdges: Dispatch<SetStateAction<Edge[]>>;
  selectedNode: Node | null;
  setSelectedNode: Dispatch<SetStateAction<Node | null>>;
}

const noop = () => {};

export const WorkflowContext = createContext<WorkflowContextValue>({
  addedNodes: [],
  setAddedNodes: noop,
  nodeEdges: [],
  setNodeEdges: noop,
  selectedNode: null,
  setSelectedNode: noop,
});

export function useWorkflow(): WorkflowContextValue {
  return useContext(WorkflowContext);
}
