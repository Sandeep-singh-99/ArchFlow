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
import { isDomainGroupNode } from "@/lib/autoLayout";

function getNodeSize(node: Node, fallbackW: number, fallbackH: number) {
  const styleW = typeof node.style?.width === "number" ? node.style.width : parseFloat(String(node.style?.width || ""));
  const styleH = typeof node.style?.height === "number" ? node.style.height : parseFloat(String(node.style?.height || ""));
  return {
    w: node.measured?.width || (Number.isFinite(styleW) ? styleW : undefined) || node.width || fallbackW,
    h: node.measured?.height || (Number.isFinite(styleH) ? styleH : undefined) || node.height || fallbackH,
  };
}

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
      const hasPositionChange = changes.some((c) => c.type === "position");
      const hasResizeStartOrMove = changes.some(
        (c) => c.type === "dimensions" && c.resizing === true
      );
      const hasResizeEnd = changes.some(
        (c) => c.type === "dimensions" && c.resizing === false
      );

      if (hasResizeEnd) {
        const next = applyNodeChanges(changes, getNodes() || []);
        setNodes(next);
        setAddedNodes(next);
        debouncedAutoSave(next);
        return;
      }

      setNodes((nodesSnapshot: Node[]) =>
        applyNodeChanges(changes, nodesSnapshot || [])
      );

      if (!hasPositionChange && !hasResizeStartOrMove) {
        setAddedNodes((nodesSnapshot: Node[]) =>
          applyNodeChanges(changes, nodesSnapshot || [])
        );
      }
    },
    [setNodes, setAddedNodes, getNodes, debouncedAutoSave]
  );

  const onNodeDragStop = useCallback(
    (_event: React.MouseEvent, node: Node) => {
      let currentNodes = getNodes() || [];
      let updatedDragged: Node = node;

      if (!isDomainGroupNode(node)) {
        const domainNodes = currentNodes.filter(isDomainGroupNode);
        const currentParent = node.parentId
          ? domainNodes.find((d) => d.id === node.parentId)
          : undefined;
        const absX = (currentParent?.position?.x || 0) + (node.position?.x || 0);
        const absY = (currentParent?.position?.y || 0) + (node.position?.y || 0);
        const { w: nw, h: nh } = getNodeSize(node, 220, 120);
        const cx = absX + nw / 2;
        const cy = absY + nh / 2;

        // Find innermost domain container holding the dragged node's center
        const targetDomain = domainNodes.find((dom) => {
          const { w: dw, h: dh } = getNodeSize(dom, 560, 380);
          return (
            cx >= dom.position.x &&
            cx <= dom.position.x + dw &&
            cy >= dom.position.y &&
            cy <= dom.position.y + dh
          );
        });

        if (targetDomain && targetDomain.id !== node.parentId) {
          const domainName = String(targetDomain.data?.name || targetDomain.data?.label || "Domain");
          const domainTheme = targetDomain.data?.colorTheme || "indigo";
          updatedDragged = {
            ...node,
            parentId: targetDomain.id,
            position: {
              x: absX - targetDomain.position.x,
              y: absY - targetDomain.position.y,
            },
            data: {
              ...(node.data || {}),
              domainId: targetDomain.id,
              domainName,
              domainTheme,
            },
          };
          const others = currentNodes.filter((n) => n.id !== node.id);
          // React Flow requires parent nodes to appear before their children
          currentNodes = [
            ...others.filter(isDomainGroupNode),
            ...others.filter((n) => !isDomainGroupNode(n)),
            updatedDragged,
          ];
        } else if (!targetDomain && node.parentId) {
          const { parentId: _removed, ...rest } = node;
          void _removed;
          updatedDragged = {
            ...rest,
            position: { x: absX, y: absY },
            data: {
              ...(node.data || {}),
              domainId: undefined,
              domainName: undefined,
              domainTheme: undefined,
            },
          };
          currentNodes = currentNodes.map((n) => (n.id === node.id ? updatedDragged : n));
        }
      }

      setNodes(currentNodes);
      setSelectedNode(updatedDragged);
      setAddedNodes(currentNodes);
      debouncedAutoSave(currentNodes);
    },
    [setNodes, setSelectedNode, getNodes, setAddedNodes, debouncedAutoSave]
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
