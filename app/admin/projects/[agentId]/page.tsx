"use client";

import React, { useContext, useMemo } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useQuery } from "convex/react";
import {
  Background,
  BackgroundVariant,
  ConnectionMode,
  Edge,
  Node,
  Panel,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import {
  ArrowLeft,
  Boxes,
  Database,
  Loader2,
  Lock,
  Maximize2,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { api } from "@/convex/_generated/api";
import { UserDetailContext } from "@/context/UserDetailContext";
import { nodeTypes } from "@/app/agent-builder/_customNodes/nodeTypes";
import ErRelationshipEdge from "@/app/agent-builder/_customEdges/ErRelationshipEdge";
import FlowMiniMap from "@/app/agent-builder/_components/FlowMiniMap";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";

const edgeTypes = {
  erRelationship: ErRelationshipEdge,
  default: ErRelationshipEdge,
};

function AdminProjectViewerContent() {
  const params = useParams();
  const agentId =
    typeof params.agentId === "string"
      ? params.agentId
      : Array.isArray(params.agentId)
        ? params.agentId[0]
        : "";

  const { userDetails } = useContext(UserDetailContext);
  const project = useQuery(
    api.admin.GetProjectByIdForAdmin,
    agentId && userDetails?._id
      ? { agentId, adminUserId: userDetails._id }
      : "skip"
  );

  const { fitView, zoomIn, zoomOut } = useReactFlow();

  const nodes = useMemo(
    () => (Array.isArray(project?.nodes) ? (project.nodes as Node[]) : []),
    [project]
  );
  const edges = useMemo(
    () => (Array.isArray(project?.edges) ? (project.edges as Edge[]) : []),
    [project]
  );

  if (project === undefined) {
    return (
      <div className="h-[calc(100vh-8rem)] flex flex-col items-center justify-center gap-3 text-muted-foreground">
        <Loader2 className="h-6 w-6 animate-spin text-primary" />
        <p className="text-xs font-mono">Loading project schema...</p>
      </div>
    );
  }

  if (project === null) {
    return (
      <div className="h-[calc(100vh-8rem)] flex flex-col items-center justify-center gap-4 text-center">
        <p className="text-sm font-semibold text-foreground">Project not found</p>
        <Button asChild variant="outline" size="sm" className="gap-1.5">
          <Link href="/admin/projects">
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to User Projects
          </Link>
        </Button>
      </div>
    );
  }

  const isNosql = project.schemaType === "nosql";

  return (
    <div className="flex flex-col max-w-7xl mx-auto gap-3">
      {/* Top Info Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card/60 px-4 py-3">
        <div className="flex items-center gap-3 min-w-0">
          <Button asChild variant="ghost" size="sm" className="h-8 px-2 gap-1 shrink-0">
            <Link href="/admin/projects">
              <ArrowLeft className="h-4 w-4" />
              <span className="hidden sm:inline">Projects</span>
            </Link>
          </Button>
          <div className="h-5 w-px bg-border shrink-0" />
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h1 className="text-sm font-bold text-foreground truncate">{project.name}</h1>
              <Badge
                variant="outline"
                className={`text-[10px] font-mono gap-1 ${
                  isNosql
                    ? "border-emerald-500/30 text-emerald-400 bg-emerald-500/10"
                    : "border-amber-500/30 text-amber-400 bg-amber-500/10"
                }`}
              >
                {isNosql ? <Boxes className="h-3 w-3" /> : <Database className="h-3 w-3" />}
                {isNosql ? "NoSQL" : "SQL"}
              </Badge>
              <Badge
                variant="outline"
                className="text-[10px] font-mono gap-1 text-muted-foreground"
              >
                <Lock className="h-3 w-3" />
                Read-only
              </Badge>
            </div>
            <p className="text-[11px] text-muted-foreground truncate">
              Owner: <span className="text-foreground font-medium">{project.owner.name}</span>
              {project.owner.email ? ` (${project.owner.email})` : ""} · {nodes.length}{" "}
              {isNosql ? "collections" : "tables"} · {edges.length} relationships
            </p>
          </div>
        </div>
      </div>

      {/* Read-only React Flow Canvas */}
      <div className="relative w-full h-[calc(100vh-13rem)] min-h-[480px] rounded-xl border border-border bg-card overflow-hidden">
        <ReactFlow
          nodes={nodes}
          edges={edges}
          nodeTypes={nodeTypes}
          edgeTypes={edgeTypes}
          connectionMode={ConnectionMode.Loose}
          nodesDraggable={false}
          nodesConnectable={false}
          elementsSelectable={false}
          deleteKeyCode={null}
          fitView
          fitViewOptions={{ padding: 0.2 }}
          proOptions={{ hideAttribution: true }}
        >
          <Background variant={BackgroundVariant.Dots} gap={20} size={1} />
          <FlowMiniMap />
          <Panel position="bottom-left" className="flex items-center gap-1 rounded-lg border border-border bg-card/90 p-1 shadow-md backdrop-blur-sm">
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="h-7 w-7"
              onClick={() => zoomIn()}
              aria-label="Zoom in"
            >
              <ZoomIn className="h-3.5 w-3.5" />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="h-7 w-7"
              onClick={() => zoomOut()}
              aria-label="Zoom out"
            >
              <ZoomOut className="h-3.5 w-3.5" />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="h-7 w-7"
              onClick={() => fitView({ padding: 0.2 })}
              aria-label="Fit view"
            >
              <Maximize2 className="h-3.5 w-3.5" />
            </Button>
          </Panel>
        </ReactFlow>
      </div>
    </div>
  );
}

export default function AdminProjectViewerPage() {
  return (
    <ReactFlowProvider>
      <AdminProjectViewerContent />
    </ReactFlowProvider>
  );
}
