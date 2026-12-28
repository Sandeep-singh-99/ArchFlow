"use client";

import React, { useContext, useMemo, useState } from "react";
import { useReactFlow, type Node } from "@xyflow/react";
import { AlertCircle, AlertTriangle, CheckCircle2, ArrowRight, Lock } from "lucide-react";
import { useAuth } from "@clerk/nextjs";
import { WorkflowContext } from "@/context/WorkflowContext";
import { UserDetailContext } from "@/context/UserDetailContext";
import { canAccessFeature, getUserPlanCode, notifyFeatureLocked } from "@/lib/planAccess";
import PlanUpgradeModal from "@/components/plans/PlanUpgradeModal";
import { lintSchema, type SchemaIssue } from "@/lib/schemaLinter";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";

interface Props {
  isNoSql?: boolean;
  activePlanFeatures?: string[];
}

export default function SchemaHealthDialog({ isNoSql = false, activePlanFeatures }: Props) {
  const { addedNodes, setAddedNodes, nodeEdges, setSelectedNode } =
    useContext(WorkflowContext);
  const { userDetails } = useContext(UserDetailContext);
  const { has } = useAuth();
  const { getNode, setCenter, getZoom } = useReactFlow();
  const [open, setOpen] = useState(false);
  const [showUpgradeModal, setShowUpgradeModal] = useState(false);

  const userPlan = getUserPlanCode(userDetails, has);
  const isAllowed = canAccessFeature("schema_health", userPlan, activePlanFeatures);

  const handleOpenChange = (next: boolean) => {
    if (next && !isAllowed) {
      notifyFeatureLocked("schema_health", userPlan);
      setShowUpgradeModal(true);
      return;
    }
    setOpen(next);
  };

  const issues = useMemo(
    () => lintSchema(addedNodes || [], nodeEdges || []),
    [addedNodes, nodeEdges]
  );

  const errorCount = issues.filter((i) => i.severity === "error").length;
  const warningCount = issues.length - errorCount;

  const jumpToIssue = (issue: SchemaIssue) => {
    setOpen(false);
    if (!issue.nodeId) return;

    const target = getNode(issue.nodeId);
    if (!target) return;

    const w = target.measured?.width ?? 280;
    const h = target.measured?.height ?? 180;
    setAddedNodes((prev: Node[]) =>
      (prev || []).map((n) =>
        n.id === issue.nodeId ? { ...n, selected: true } : n.selected ? { ...n, selected: false } : n
      )
    );
    setSelectedNode(target);
    void setCenter(target.position.x + w / 2, target.position.y + h / 2, {
      zoom: Math.max(getZoom(), 0.9),
      duration: 300,
    });
  };

  return (
    <>
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogTrigger asChild>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className={`h-8 px-2.5 text-xs font-mono gap-1.5 cursor-pointer ${
            !isAllowed
              ? "border-border text-muted-foreground hover:bg-muted/50"
              : errorCount > 0
                ? "border-rose-500/40 text-rose-400 bg-rose-500/10 hover:bg-rose-500/15"
                : warningCount > 0
                  ? "border-amber-500/40 text-amber-400 bg-amber-500/10 hover:bg-amber-500/15"
                  : "border-emerald-500/30 text-emerald-400 bg-emerald-500/10 hover:bg-emerald-500/15"
          }`}
          title="Schema Linter & Health Check"
        >
          {!isAllowed ? (
            <Lock className="h-3.5 w-3.5 text-amber-400" />
          ) : errorCount > 0 ? (
            <AlertCircle className="h-3.5 w-3.5" />
          ) : warningCount > 0 ? (
            <AlertTriangle className="h-3.5 w-3.5" />
          ) : (
            <CheckCircle2 className="h-3.5 w-3.5" />
          )}
          <span className="hidden sm:inline">
            {!isAllowed
              ? "Health"
              : issues.length === 0
                ? "Healthy"
                : `${issues.length} ${issues.length === 1 ? "issue" : "issues"}`}
          </span>
          {!isAllowed && (
            <Badge className="bg-amber-400 text-black text-[9px] px-1 py-0 font-bold font-mono">
              PRO
            </Badge>
          )}
        </Button>
      </DialogTrigger>

      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-base">
            <span>Schema Health</span>
            {errorCount > 0 && (
              <Badge variant="outline" className="text-[10px] font-mono border-rose-500/40 text-rose-400 bg-rose-500/10">
                {errorCount} {errorCount === 1 ? "error" : "errors"}
              </Badge>
            )}
            {warningCount > 0 && (
              <Badge variant="outline" className="text-[10px] font-mono border-amber-500/40 text-amber-400 bg-amber-500/10">
                {warningCount} {warningCount === 1 ? "warning" : "warnings"}
              </Badge>
            )}
          </DialogTitle>
          <DialogDescription className="text-xs">
            {isNoSql
              ? "Live checks for broken references, duplicate collection names, and duplicate fields. Click any issue to jump to it."
              : "Live checks for missing PKs, broken edge handles, duplicate names, and unindexed foreign keys. Click any issue to jump to it."}
          </DialogDescription>
        </DialogHeader>

        <div className="max-h-[60vh] overflow-y-auto space-y-2 pr-1">
          {issues.length === 0 ? (
            <div className="py-8 flex flex-col items-center justify-center gap-2 text-center text-muted-foreground">
              <CheckCircle2 className="h-8 w-8 text-emerald-400" />
              <p className="text-sm font-medium text-foreground">No schema issues found</p>
              <p className="text-xs">
                {isNoSql
                  ? "All collections, fields, and references look healthy."
                  : "All tables, keys, and relationships look healthy."}
              </p>
            </div>
          ) : (
            issues.map((issue) => {
              const isError = issue.severity === "error";
              return (
                <button
                  key={issue.id}
                  type="button"
                  onClick={() => jumpToIssue(issue)}
                  className="w-full text-left flex items-start justify-between gap-3 rounded-lg border border-border bg-card/60 hover:bg-muted/50 p-3 transition-colors cursor-pointer group"
                >
                  <div className="flex items-start gap-2.5 min-w-0">
                    {isError ? (
                      <AlertCircle className="h-4 w-4 text-rose-400 shrink-0 mt-0.5" />
                    ) : (
                      <AlertTriangle className="h-4 w-4 text-amber-400 shrink-0 mt-0.5" />
                    )}
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-foreground">{issue.title}</p>
                      <p className="text-[11px] text-muted-foreground mt-0.5">{issue.detail}</p>
                    </div>
                  </div>
                  {issue.nodeId && (
                    <ArrowRight className="h-3.5 w-3.5 text-muted-foreground group-hover:text-foreground shrink-0 mt-0.5" />
                  )}
                </button>
              );
            })
          )}
        </div>
      </DialogContent>
    </Dialog>
    <PlanUpgradeModal
      open={showUpgradeModal}
      onOpenChange={setShowUpgradeModal}
      featureKey="schema_health"
      currentPlan={userPlan}
    />
    </>
  );
}
