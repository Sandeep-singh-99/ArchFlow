"use client";
import React, { useContext, useState } from "react";
import Header from "../_components/Header";
import {
  ReactFlow,
  ConnectionMode,
  useReactFlow,
  Background,
  BackgroundVariant,
  Panel,
  Node,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";

import { nodeTypes } from "../_customNodes/nodeTypes";
import ErRelationshipEdge from "../_customEdges/ErRelationshipEdge";

const edgeTypes = {
  erRelationship: ErRelationshipEdge,
  default: ErRelationshipEdge,
};

import AgentToolsPanel from "../_components/AgentToolsPanel";
import SettingPanel from "../_components/SettingPanel";
import FlowControls, { BackgroundVariantType } from "../_components/FlowControls";
import FlowMiniMap from "../_components/FlowMiniMap";
import { WorkflowContext } from "@/context/WorkflowContext";
import { useParams } from "next/navigation";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Save, Loader, Layers, Plus, Sparkles, Undo2, Redo2, ArrowLeft } from "lucide-react";
import { UserDetailContext } from "@/context/UserDetailContext";
import { useAuth } from "@clerk/nextjs";
import { getUserPlanCode, canAccessFeature, notifyFeatureLocked, FeatureKey } from "@/lib/planAccess";
import { Badge } from "@/components/ui/badge";
import AiAutoConnectBar from "../_components/AiAutoConnectBar";
import PlanUpgradeModal from "@/components/plans/PlanUpgradeModal";
import { useProjectSync } from "@/hooks/useProjectSync";
import { useCanvasLayout } from "@/hooks/useCanvasLayout";
import { useCanvasSelection } from "@/hooks/useCanvasSelection";
import { useCanvasHistory } from "@/hooks/useCanvasHistory";

export default function AgentBuilder() {
  const {
    addedNodes,
    setAddedNodes,
    nodeEdges,
    setNodeEdges,
    selectedNode,
    setSelectedNode,
  } = useContext(WorkflowContext);

  const { deleteElements, fitView, getNodes, getEdges } = useReactFlow();
  const [nodes, setNodes] = useState<Node[]>(() => addedNodes || []);
  const [prevAddedNodes, setPrevAddedNodes] = useState<Node[]>(addedNodes);

  if (addedNodes !== prevAddedNodes) {
    setPrevAddedNodes(addedNodes);
    setNodes(addedNodes || []);
  }

  const { agentId } = useParams();
  const [isLocked, setIsLocked] = useState(false);
  const [bgVariant, setBgVariant] = useState<BackgroundVariantType>("dots");
  const [showMiniMap, setShowMiniMap] = useState(true);
  const { userDetails } = useContext(UserDetailContext);
  const { has } = useAuth();
  const userPlan = getUserPlanCode(userDetails, has);
  const canAccessDomain = canAccessFeature("domain_grouping", userPlan);
  const canAccessAi = canAccessFeature("ai_copilot", userPlan);
  const [showUpgradeModal, setShowUpgradeModal] = useState(false);
  const [upgradeFeature, setUpgradeFeature] = useState<FeatureKey>("domain_grouping");

  const { agentDetail, notFound, isSaving, syncVersion, saveNodeAndEdges, debouncedAutoSave } = useProjectSync({
    agentId: agentId as string,
    getNodes,
    getEdges,
    setAddedNodes,
    setNodeEdges,
    setSelectedNode,
  });

  const {
    selectedNodesList,
    onNodesChange,
    onNodeDragStop,
    onEdgesChange,
    onConnect,
    onPaneClick,
    onEdgeClick,
    onEdgeDoubleClick,
    handleCanvasWrapperClick,
  } = useCanvasSelection({
    addedNodes,
    setNodes,
    setAddedNodes,
    setNodeEdges,
    setSelectedNode,
    getNodes,
    deleteElements,
    debouncedAutoSave,
  });

  const { isArranging, handleAutoArrange, handleGroupSelection } = useCanvasLayout({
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
  });

  const { canUndo, canRedo, undo, redo } = useCanvasHistory(
    addedNodes || [],
    nodeEdges || [],
    ({ nodes: nextNodes, edges: nextEdges }) => {
      setNodes(nextNodes);
      setAddedNodes(nextNodes);
      setNodeEdges(nextEdges);
      setSelectedNode(null);
      debouncedAutoSave(nextNodes);
    }
  );

  if (notFound) {
    return (
      <div className="h-screen w-screen flex flex-col items-center justify-center bg-background px-4 text-center gap-4">
        <div className="space-y-1.5 max-w-sm">
          <h1 className="text-lg font-bold text-foreground">Project not found</h1>
          <p className="text-xs text-muted-foreground">
            This project may have been deleted or you don&apos;t have access to it.
          </p>
        </div>
        <Button asChild variant="outline" size="sm" className="gap-1.5">
          <Link href="/dashboard">
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>Back to Dashboard</span>
          </Link>
        </Button>
      </div>
    );
  }

  return (
    <div className="flex flex-col h-screen w-screen overflow-hidden bg-background">
      <Header key={agentDetail?._id} agentDetail={agentDetail} onVersionChange={syncVersion} />
      <div className="flex-1 w-full relative" onClick={handleCanvasWrapperClick}>
        <ReactFlow
          onlyRenderVisibleElements={true}
          colorMode="dark"
          connectionMode={ConnectionMode.Loose}
          nodes={nodes}
          edges={nodeEdges || []}
          onNodesChange={onNodesChange}
          onEdgesChange={onEdgesChange}
          onConnect={onConnect}
          onNodeClick={(_e, node) => setSelectedNode(node)}
          onNodeDragStop={onNodeDragStop}
          onPaneClick={onPaneClick}
          onEdgeClick={onEdgeClick}
          onEdgeDoubleClick={onEdgeDoubleClick}
          deleteKeyCode={null}
          edgesReconnectable={false}
          nodeTypes={nodeTypes}
          edgeTypes={edgeTypes}
          defaultEdgeOptions={{
            animated: true,
            style: { stroke: "#10b981", strokeWidth: 2 },
            interactionWidth: 36,
            labelStyle: { fill: "#ffffff", fontWeight: 500, fontSize: 11 },
            labelBgStyle: { fill: "rgba(0, 0, 0, 0.75)", stroke: "#ffffff", strokeWidth: 1 },
            labelBgPadding: [12, 6],
            labelBgBorderRadius: 8,
          }}
          fitView
          nodesDraggable={!isLocked}
          nodesConnectable={!isLocked}
          elementsSelectable={!isLocked}
        >
          {/* Custom Theme-Adaptive Canvas Background Pattern */}
          {bgVariant !== "none" && (
            <Background
              variant={
                bgVariant === "lines"
                  ? BackgroundVariant.Lines
                  : bgVariant === "cross"
                  ? BackgroundVariant.Cross
                  : BackgroundVariant.Dots
              }
              gap={bgVariant === "lines" ? 24 : 16}
              size={bgVariant === "lines" ? 1 : bgVariant === "cross" ? 6 : 1.2}
              className="opacity-40 dark:opacity-30"
            />
          )}

          {/* Canvas Floating Control Center */}
          <FlowControls
            isLocked={isLocked}
            setIsLocked={setIsLocked}
            bgVariant={bgVariant}
            setBgVariant={setBgVariant}
            showMiniMap={showMiniMap}
            setShowMiniMap={setShowMiniMap}
            onAutoArrange={handleAutoArrange}
            isArranging={isArranging}
          />

          {/* Multi-Selection Domain Grouping Toolbar */}
          {selectedNodesList.length >= 2 && (
            <Panel position="top-center" className="mt-3">
              <div className="flex items-center gap-2.5 px-3.5 py-1.5 bg-card/95 dark:bg-zinc-900/95 backdrop-blur-md border border-border shadow-2xl rounded-xl animate-in fade-in slide-in-from-top-2 duration-150">
                <div className="flex items-center gap-2 text-xs font-semibold text-foreground">
                  <Layers className="h-4 w-4 text-indigo-500" />
                  <span>{selectedNodesList.length} items selected</span>
                </div>

                <div className="h-4 w-px bg-border mx-1" />

                <Button
                  size="sm"
                  onClick={() => {
                    if (!canAccessDomain) {
                      notifyFeatureLocked("domain_grouping", userPlan);
                      setUpgradeFeature("domain_grouping");
                      setShowUpgradeModal(true);
                    } else {
                      handleGroupSelection();
                    }
                  }}
                  className="h-7 text-xs gap-1.5 font-medium bg-indigo-600 hover:bg-indigo-700 text-white cursor-pointer shadow-xs"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Group into Custom Domain</span>
                  {!canAccessDomain && (
                    <Badge className="bg-amber-400 text-black text-[9px] px-1 py-0 font-bold ml-1 font-mono">
                      PRO
                    </Badge>
                  )}
                </Button>
              </div>
            </Panel>
          )}

          {/* Radar MiniMap */}
          {showMiniMap && <FlowMiniMap />}

          {/* Left Palette: System Components */}
          <Panel position="top-left" className="flex flex-col gap-2 z-30">
            <AgentToolsPanel agentDetail={agentDetail} />
          </Panel>

          {/* Right Inspector: Node Specifications (only visible when a node is selected) */}
          {selectedNode && (
            <Panel position="top-right">
              <SettingPanel onSave={(updatedNodes: Node[]) => debouncedAutoSave(updatedNodes)} />
            </Panel>
          )}

          {/* Empty Canvas Quick Starter */}
          {(!nodes || nodes.length === 0) && (!addedNodes || addedNodes.length === 0) && (
            <Panel position="top-center" className="mt-20 pointer-events-auto">
              <div className="max-w-md p-6 rounded-2xl bg-card/95 dark:bg-zinc-900/95 backdrop-blur-xl border border-border shadow-2xl text-center space-y-4 animate-in fade-in zoom-in-95 duration-200">
                <div className="w-12 h-12 rounded-xl bg-gradient-to-br from-indigo-500/20 via-emerald-500/20 to-teal-500/20 border border-indigo-500/30 flex items-center justify-center mx-auto text-indigo-500">
                  <Sparkles className="h-6 w-6" />
                </div>
                <div className="space-y-1">
                  <h3 className="font-bold text-base text-foreground">
                    Database Schema Canvas
                  </h3>
                  <p className="text-xs text-muted-foreground leading-relaxed">
                    Start designing your database schema using the tools palette on the left.
                  </p>
                </div>
              </div>
            </Panel>
          )}

          {/* Bottom Center: Undo/Redo, Save & AI Auto-Connect Actions */}
          <Panel position="bottom-center">
            <div className="flex items-end gap-2">
              <div className="flex items-center rounded-lg border border-border bg-zinc-900 p-0.5 shadow-md">
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  onClick={undo}
                  disabled={!canUndo}
                  title="Undo (Ctrl+Z)"
                  aria-label="Undo"
                  className="h-8 w-8 text-zinc-200 hover:bg-zinc-800 hover:text-white disabled:opacity-40 cursor-pointer"
                >
                  <Undo2 className="h-4 w-4" />
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  onClick={redo}
                  disabled={!canRedo}
                  title="Redo (Ctrl+Y)"
                  aria-label="Redo"
                  className="h-8 w-8 text-zinc-200 hover:bg-zinc-800 hover:text-white disabled:opacity-40 cursor-pointer"
                >
                  <Redo2 className="h-4 w-4" />
                </Button>
              </div>
              <Button
                onClick={() => void saveNodeAndEdges(undefined, undefined, true)}
                disabled={isSaving}
                className="gap-2 font-semibold bg-zinc-900 hover:bg-zinc-800 text-white border border-border shadow-md cursor-pointer"
              >
                {isSaving ? (
                  <>
                    <Loader className="h-4 w-4 animate-spin text-white" />
                    <span className="text-white">Saving...</span>
                  </>
                ) : (
                  <>
                    <Save className="h-4 w-4 text-white" />
                    <span className="text-white">Save</span>
                  </>
                )}
              </Button>

              <AiAutoConnectBar
                nodes={nodes.length > 0 ? nodes : addedNodes || []}
                edges={nodeEdges || []}
                canAccessAi={canAccessAi}
                onLockedClick={() => {
                  notifyFeatureLocked("ai_copilot", userPlan);
                  setUpgradeFeature("ai_copilot");
                  setShowUpgradeModal(true);
                }}
                onPreviewChange={(previewNodes, previewEdges) => {
                  setNodes(previewNodes);
                  setAddedNodes(previewNodes);
                  setNodeEdges(previewEdges);
                }}
                onApply={(finalNodes, finalEdges) => {
                  setNodes(finalNodes);
                  setAddedNodes(finalNodes);
                  setNodeEdges(finalEdges);
                  void saveNodeAndEdges(finalNodes, finalEdges, false);
                }}
                onReject={(originalNodes, originalEdges) => {
                  setNodes(originalNodes);
                  setAddedNodes(originalNodes);
                  setNodeEdges(originalEdges);
                }}
              />
            </div>
          </Panel>
        </ReactFlow>

        <PlanUpgradeModal
          open={showUpgradeModal}
          onOpenChange={setShowUpgradeModal}
          featureKey={upgradeFeature}
          currentPlan={userPlan}
        />
      </div>
    </div>
  );
}
