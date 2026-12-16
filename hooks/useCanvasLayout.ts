"use client";

import { useCallback, useState } from "react";
import type { Edge, Node } from "@xyflow/react";
import { toast } from "sonner";
import { getAutoLayout, isDomainGroupNode } from "@/lib/autoLayout";
import { resolveNodeFieldHandle, isFieldHandle } from "@/lib/fieldHandleResolver";
import { DomainPreset } from "@/lib/domainThemes";

interface UseCanvasLayoutParams {
  nodes: Node[];
  addedNodes: Node[];
  nodeEdges: Edge[];
  selectedNodesList: Node[];
  setNodes: React.Dispatch<React.SetStateAction<Node[]>>;
  setAddedNodes: React.Dispatch<React.SetStateAction<Node[]>>;
  setNodeEdges: React.Dispatch<React.SetStateAction<Edge[]>>;
  setSelectedNode: React.Dispatch<React.SetStateAction<Node | null>>;
  fitView: (options?: { duration?: number; padding?: number }) => void;
  saveNodeAndEdges: (
    updatedNodes?: Node[],
    updatedEdges?: Edge[],
    showToast?: boolean
  ) => Promise<boolean>;
}

export function useCanvasLayout({
  nodes,
  addedNodes,
  nodeEdges,
  selectedNodesList,
  setNodes,
  setAddedNodes,
  setNodeEdges,
  setSelectedNode,
  fitView,
  saveNodeAndEdges,
}: UseCanvasLayoutParams) {
  const [isArranging, setIsArranging] = useState(false);

  const handleAutoArrange = useCallback(
    (direction: "LR" | "TB" = "LR") => {
      const currentNodes = nodes.length > 0 ? nodes : addedNodes;
      if (!currentNodes || currentNodes.length === 0) {
        toast.info("No nodes on the canvas to arrange");
        return;
      }

      setIsArranging(true);
      try {
        const layout = getAutoLayout(currentNodes, nodeEdges, {
          direction,
          nodeSep: 80,
          rankSep: 110,
        });

        const isHorizontal = direction === "LR";
        const updatedEdges = (nodeEdges || []).map((e: Edge) => {
          const hasSourceFieldHandle = isFieldHandle(e.sourceHandle);
          const hasTargetFieldHandle = isFieldHandle(e.targetHandle);

          if (hasSourceFieldHandle && hasTargetFieldHandle) {
            return e;
          }

          const srcNode = currentNodes.find((n: Node) => n.id === e.source);
          const tgtNode = currentNodes.find((n: Node) => n.id === e.target);
          if (srcNode && tgtNode) {
            const srcSide = isHorizontal ? "right" : "bottom";
            const tgtSide = isHorizontal ? "left" : "top";
            const srcH = resolveNodeFieldHandle(
              srcNode,
              typeof e.data?.sourceColumn === "string" ? e.data.sourceColumn : undefined,
              "parent",
              "right",
              tgtNode
            );
            const tgtH = resolveNodeFieldHandle(
              tgtNode,
              typeof e.data?.targetColumn === "string" ? e.data.targetColumn : undefined,
              "child",
              "left",
              srcNode
            );

            return {
              ...e,
              sourceHandle: srcH.isFieldConnection ? srcH.handleId : srcSide,
              targetHandle: tgtH.isFieldConnection ? tgtH.handleId : tgtSide,
              data: {
                ...(e.data || {}),
                sourceColumn: srcH.colName || e.data?.sourceColumn,
                targetColumn: tgtH.colName || e.data?.targetColumn,
              },
            };
          }

          return {
            ...e,
            sourceHandle: isHorizontal ? "right" : "bottom",
            targetHandle: isHorizontal ? "left" : "top",
          };
        });

        setNodes(layout.nodes);
        setAddedNodes(layout.nodes);
        setNodeEdges(updatedEdges);
        void saveNodeAndEdges(layout.nodes, updatedEdges, false);
        toast.success(
          `Schema organized (${direction === "LR" ? "Left-to-Right" : "Top-to-Bottom"} hierarchical layout)`
        );

        setTimeout(() => {
          fitView({ duration: 500, padding: 0.25 });
        }, 50);
      } catch (err) {
        console.error("Auto-layout failed:", err);
        toast.error("Auto-layout encountered an error");
      } finally {
        setIsArranging(false);
      }
    },
    [nodes, addedNodes, nodeEdges, setNodes, setAddedNodes, setNodeEdges, fitView, saveNodeAndEdges]
  );

  const handleGroupSelection = useCallback(
    (preset?: DomainPreset) => {
      if (!selectedNodesList || selectedNodesList.length === 0) return;

      let minX = Infinity;
      let minY = Infinity;
      let maxX = -Infinity;
      let maxY = -Infinity;

      const currentNodes = nodes.length > 0 ? nodes : addedNodes;
      selectedNodesList.forEach((node: Node) => {
        const parent = node.parentId
          ? currentNodes.find((n: Node) => n.id === node.parentId)
          : null;
        const absX = (parent?.position?.x || 0) + (node.position?.x || 0);
        const absY = (parent?.position?.y || 0) + (node.position?.y || 0);
        const w = node.measured?.width || node.width || 300;
        const h = node.measured?.height || node.height || 200;

        minX = Math.min(minX, absX);
        minY = Math.min(minY, absY);
        maxX = Math.max(maxX, absX + w);
        maxY = Math.max(maxY, absY + h);
      });

      const padding = 45;
      const headerHeight = 65;

      const domainX = Math.round(minX - padding);
      const domainY = Math.round(minY - padding - headerHeight);
      const domainWidth = Math.max(380, Math.round(maxX - minX + padding * 2));
      const domainHeight = Math.max(260, Math.round(maxY - minY + padding * 2 + headerHeight));

      const domainId = `domain-${Date.now()}`;
      const domainName = preset?.name || "New Domain";
      const domainTheme = preset?.theme || "indigo";
      const domainDesc = preset?.description || "Bounded context domain container";
      const domainIcon = preset?.icon || "Layers";

      const newDomainNode: Node = {
        id: domainId,
        type: "DomainGroupNode",
        position: { x: domainX, y: domainY },
        style: { width: domainWidth, height: domainHeight },
        data: {
          label: domainName,
          name: domainName,
          description: domainDesc,
          colorTheme: domainTheme,
          icon: domainIcon,
          isDomainGroup: true,
        },
      };

      const selectedIds = new Set(selectedNodesList.map((n) => n.id));

      const updatedNodes = currentNodes.map((node: Node) => {
        if (selectedIds.has(node.id)) {
          const currentParent = node.parentId
            ? currentNodes.find((n: Node) => n.id === node.parentId)
            : null;
          const absX = (currentParent?.position?.x || 0) + (node.position?.x || 0);
          const absY = (currentParent?.position?.y || 0) + (node.position?.y || 0);

          return {
            ...node,
            parentId: domainId,
            position: {
              x: Math.round(absX - domainX),
              y: Math.round(absY - domainY),
            },
            data: {
              ...(node.data || {}),
              domainId,
              domainName,
              domainTheme,
            },
          };
        }
        return node;
      });

      const nonChildNodes = updatedNodes.filter((n: Node) => !selectedIds.has(n.id));
      const childNodes = updatedNodes.filter((n: Node) => selectedIds.has(n.id));

      const finalNodes = [
        newDomainNode,
        ...nonChildNodes.filter((n: Node) => isDomainGroupNode(n)),
        ...nonChildNodes.filter((n: Node) => !isDomainGroupNode(n)),
        ...childNodes,
      ];

      setNodes(finalNodes);
      setAddedNodes(finalNodes);
      setSelectedNode(newDomainNode);
      void saveNodeAndEdges(finalNodes);
      toast.success(`Grouped ${selectedNodesList.length} tables into Custom Domain`);
    },
    [selectedNodesList, nodes, addedNodes, setNodes, setAddedNodes, setSelectedNode, saveNodeAndEdges]
  );

  return {
    isArranging,
    handleAutoArrange,
    handleGroupSelection,
  };
}
