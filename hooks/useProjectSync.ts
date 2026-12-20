"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useConvex, useMutation } from "convex/react";
import { useReactFlow, type Edge, type Node } from "@xyflow/react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api";
import { Agent } from "@/types/AgentTypes";
import { restoreSqlColumnStrings } from "@/lib/ai/autoConnectPreview";

interface UseProjectSyncParams {
  agentId: string;
  getNodes: () => Node[];
  getEdges: () => Edge[];
  setAddedNodes: React.Dispatch<React.SetStateAction<Node[]>>;
  setNodeEdges: React.Dispatch<React.SetStateAction<Edge[]>>;
  setSelectedNode: React.Dispatch<React.SetStateAction<Node | null>>;
}

export function useProjectSync({
  agentId,
  getNodes,
  getEdges,
  setAddedNodes,
  setNodeEdges,
  setSelectedNode,
}: UseProjectSyncParams) {
  const convex = useConvex();
  const { getViewport } = useReactFlow();
  const updateAgentDetail = useMutation(api.agent.UpdateAgentDetail);

  const [agentDetail, setAgentDetail] = useState<Agent>();
  const [isSaving, setIsSaving] = useState(false);

  const autoSaveTimerRef = useRef<NodeJS.Timeout | null>(null);
  const saveSequenceRef = useRef(0);
  const serverVersionRef = useRef<number | undefined>(undefined);

  useEffect(() => {
    let cancelled = false;
    setSelectedNode(null);

    convex
      .query(api.agent.GetAgentById, { agentId })
      .then((results) => {
        if (cancelled) return;
        const loaded = (results || undefined) as Agent | undefined;
        setAgentDetail(loaded);
        serverVersionRef.current = loaded?.version;
      })
      .catch((err) => {
        console.error("Failed to load project:", err);
      });

    return () => {
      cancelled = true;
    };
  }, [agentId, convex, setSelectedNode]);

  useEffect(() => {
    if (!agentDetail) return;
    const savedNodes: Node[] = (agentDetail.nodes || []) as Node[];
    setAddedNodes(savedNodes.map(restoreSqlColumnStrings));
    setNodeEdges((agentDetail.edges || []) as Edge[]);
  }, [agentDetail, setAddedNodes, setNodeEdges]);

  const agentTableId = agentDetail?._id;

  const saveNodeAndEdges = useCallback(
    async (
      updatedNodes?: Node[],
      updatedEdges?: Edge[],
      showToast: boolean = false
    ) => {
      if (!agentTableId) return false;
      if (autoSaveTimerRef.current) {
        clearTimeout(autoSaveTimerRef.current);
        autoSaveTimerRef.current = null;
      }

      const seq = ++saveSequenceRef.current;

      try {
        setIsSaving(true);
        const nodesToSave = updatedNodes ?? getNodes();
        const edgesToSave = updatedEdges ?? getEdges();

        const result = await updateAgentDetail({
          id: agentTableId,
          edges: edgesToSave,
          viewport: getViewport(),
          nodes: nodesToSave,
          expectedVersion: serverVersionRef.current,
        });

        if (seq === saveSequenceRef.current && result && typeof result.version === "number") {
          serverVersionRef.current = result.version;
        }

        if (showToast) {
          toast.success("Database schema saved!");
        }
        return true;
      } catch (err) {
        console.error(err);
        toast.error(
          err instanceof Error && err.message.includes("Version conflict")
            ? "Schema was updated elsewhere. Refresh to sync the latest version."
            : "Failed to save database schema"
        );
        return false;
      } finally {
        if (seq === saveSequenceRef.current) {
          setIsSaving(false);
        }
      }
    },
    [agentTableId, getNodes, getEdges, getViewport, updateAgentDetail]
  );

  const debouncedAutoSave = useCallback(
    (updatedNodes?: Node[], updatedEdges?: Edge[]) => {
      if (autoSaveTimerRef.current) {
        clearTimeout(autoSaveTimerRef.current);
      }
      autoSaveTimerRef.current = setTimeout(() => {
        void saveNodeAndEdges(updatedNodes, updatedEdges, false);
      }, 1000);
    },
    [saveNodeAndEdges]
  );

  useEffect(() => {
    return () => {
      if (autoSaveTimerRef.current) {
        clearTimeout(autoSaveTimerRef.current);
      }
    };
  }, []);

  return {
    agentDetail,
    isSaving,
    saveNodeAndEdges,
    debouncedAutoSave,
  };
}
