"use client";

import { useCallback, useRef, useState } from "react";
import {
  addEdge,
  applyEdgeChanges,
  applyNodeChanges,
  useOnSelectionChange,
  type Connection,
  type Edge,
  type EdgeChange,
  type Node,
  type NodeChange,
  type OnSelectionChangeParams,
} from "@xyflow/react";
import { toast } from "sonner";

interface UseCanvasSelectionParams {
  addedNodes: Node[];
  setNodes: React.Dispatch<React.SetStateAction<Node[]>>;
  setAddedNodes: React.Dispatch<React.SetStateAction<Node[]>>;
  setNodeEdges: React.Dispatch<React.SetStateAction<Edge[]>>;
  setSelectedNode: React.Dispatch<React.SetStateAction<Node | null>>;
  getNodes: () => Node[];
  deleteElements: (params: { edges?: { id: string }[] }) => void;
  debouncedAutoSave: (updatedNodes?: Node[], updatedEdges?: Edge[]) => void;
}

export function useCanvasSelection({
  addedNodes,
  setNodes,
  setAddedNodes,
  setNodeEdges,
  setSelectedNode,
  getNodes,
  deleteElements,
  debouncedAutoSave,
}: UseCanvasSelectionParams) {
  const [selectedNodesList, setSelectedNodesList] = useState<Node[]>([]);
  const lastEdgeClickRef = useRef<{ id: string; time: number } | null>(null);

  const clearNodeSelection = useCallback(() => {
    setSelectedNode(null);
    setNodes((nds: Node[]) =>
      (nds || []).map((n) => (n.selected ? { ...n, selected: false } : n))
    );
    setAddedNodes((nds: Node[]) =>
      (nds || []).map((n) => (n.selected ? { ...n, selected: false } : n))
    );
  }, [setNodes, setAddedNodes, setSelectedNode]);

  const onNodesChange = useCallback(
    (changes: NodeChange[]) => {
      setNodes((nodesSnapshot: Node[]) =>
        applyNodeChanges(changes, nodesSnapshot || [])
      );

      const hasPositionChange = changes.some((c) => c.type === "position");
      if (!hasPositionChange) {
        setAddedNodes((nodesSnapshot: Node[]) =>
          applyNodeChanges(changes, nodesSnapshot || [])
        );
      }
    },
    [setNodes, setAddedNodes]
  );

  const onNodeDragStop = useCallback(
    (_event: React.MouseEvent, node: Node) => {
      setSelectedNode(node);
      const currentNodes = getNodes();
      setAddedNodes(currentNodes);
      debouncedAutoSave(currentNodes);
    },
    [setSelectedNode, getNodes, setAddedNodes, debouncedAutoSave]
  );

  const onEdgesChange = useCallback(
    (changes: EdgeChange[]) =>
      setNodeEdges((edgesSnapshot: Edge[]) =>
        applyEdgeChanges(changes, edgesSnapshot || [])
      ),
    [setNodeEdges]
  );

  const onConnect = useCallback(
    (params: Connection) =>
      setNodeEdges((edgesSnapshot: Edge[]) => {
        const allNodes = addedNodes || [];
        const sourceNode = allNodes.find((n: Node) => n.id === params.source);
        const targetNode = allNodes.find((n: Node) => n.id === params.target);
        const isEnumEdge =
          sourceNode?.type === "SqlEnumNode" || targetNode?.type === "SqlEnumNode";

        const newEdges = addEdge(
          {
            ...params,
            type: "erRelationship",
            data: {
              cardinality: isEnumEdge ? "enum" : "1:N",
            },
            animated: true,
            style: {
              stroke: isEnumEdge ? "#f59e0b" : "#10b981",
              strokeWidth: 2,
            },
            label: isEnumEdge ? "ENUM" : "1:N",
          },
          edgesSnapshot || []
        );
        debouncedAutoSave(undefined, newEdges);
        return newEdges;
      }),
    [setNodeEdges, addedNodes, debouncedAutoSave]
  );

  const disconnectEdge = useCallback(
    (edge: Edge | string) => {
      const edgeId = typeof edge === "string" ? edge : edge?.id;
      if (!edgeId) return;

      deleteElements({ edges: [{ id: edgeId }] });
      setNodeEdges((eds: Edge[]) => {
        const remaining = (eds || []).filter((e: Edge) => e.id !== edgeId);
        debouncedAutoSave(undefined, remaining);
        return remaining;
      });
      toast.info("Connection disconnected");
    },
    [deleteElements, setNodeEdges, debouncedAutoSave]
  );

  const onEdgeClick = useCallback(
    (event: React.MouseEvent, edge: Edge) => {
      event?.stopPropagation?.();
      clearNodeSelection();

      const now = Date.now();
      const isFastClick =
        lastEdgeClickRef.current &&
        lastEdgeClickRef.current.id === edge?.id &&
        now - lastEdgeClickRef.current.time < 500;

      if (event.detail >= 2 || isFastClick) {
        disconnectEdge(edge);
        lastEdgeClickRef.current = null;
        return;
      }

      lastEdgeClickRef.current = { id: edge?.id, time: now };
    },
    [clearNodeSelection, disconnectEdge]
  );

  const onEdgeDoubleClick = useCallback(
    (event: React.MouseEvent, edge: Edge) => {
      event?.stopPropagation?.();
      setSelectedNode(null);
      disconnectEdge(edge);
      lastEdgeClickRef.current = null;
    },
    [disconnectEdge, setSelectedNode]
  );

  const onNodeSelect = useCallback(
    ({ nodes }: OnSelectionChangeParams) => {
      setSelectedNodesList(nodes || []);
      if (nodes && nodes.length === 1) {
        setSelectedNode(nodes[0]);
      } else if (!nodes || nodes.length === 0) {
        setSelectedNode(null);
      }
    },
    [setSelectedNode]
  );

  useOnSelectionChange({
    onChange: onNodeSelect,
  });

  const handleCanvasWrapperClick = useCallback(
    (e: React.MouseEvent) => {
      const target = e.target as HTMLElement;
      const isNode = target.closest(".react-flow__node");
      const isPanel =
        target.closest(".react-flow__panel") ||
        target.closest("[role='dialog']") ||
        target.closest("[role='menu']");
      if (!isNode && !isPanel) {
        setSelectedNode(null);
        setAddedNodes((nds: Node[]) =>
          (nds || []).map((n) => (n.selected ? { ...n, selected: false } : n))
        );
      }
    },
    [setSelectedNode, setAddedNodes]
  );

  return {
    selectedNodesList,
    onNodesChange,
    onNodeDragStop,
    onEdgesChange,
    onConnect,
    onPaneClick: clearNodeSelection,
    onEdgeClick,
    onEdgeDoubleClick,
    handleCanvasWrapperClick,
  };
}
