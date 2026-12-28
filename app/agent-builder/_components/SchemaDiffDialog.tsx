"use client";

import React, { useContext, useMemo, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { Check, Copy, GitCompareArrows, Lock, Save, Trash2 } from "lucide-react";
import { useAuth } from "@clerk/nextjs";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import type { Agent } from "@/types/AgentTypes";
import { WorkflowContext } from "@/context/WorkflowContext";
import { UserDetailContext } from "@/context/UserDetailContext";
import { canAccessFeature, getUserPlanCode, notifyFeatureLocked } from "@/lib/planAccess";
import PlanUpgradeModal from "@/components/plans/PlanUpgradeModal";
import { diffSchemas } from "@/lib/schemaDiff";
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
  agentDetail?: Agent;
  onVersionChange?: (version: number) => void;
  activePlanFeatures?: string[];
}

export default function SchemaDiffDialog({
  agentDetail,
  onVersionChange,
  activePlanFeatures,
}: Props) {
  const { addedNodes, nodeEdges } = useContext(WorkflowContext);
  const { userDetails } = useContext(UserDetailContext);
  const { has } = useAuth();
  const [open, setOpen] = useState(false);
  const [showUpgradeModal, setShowUpgradeModal] = useState(false);
  const [selectedId, setSelectedId] = useState<string>("");
  const [copied, setCopied] = useState(false);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const userPlan = getUserPlanCode(userDetails, has);
  const isAllowed = canAccessFeature("schema_diff", userPlan, activePlanFeatures);

  const handleOpenChange = (next: boolean) => {
    if (next && !isAllowed) {
      notifyFeatureLocked("schema_diff", userPlan);
      setShowUpgradeModal(true);
      return;
    }
    setOpen(next);
  };

  const agentTableId = agentDetail?._id;
  const snapshots = useQuery(
    api.snapshots.GetSchemaSnapshots,
    open && agentTableId ? { agentTableId } : "skip"
  );

  const effectiveId = selectedId || (snapshots?.[0]?._id ? String(snapshots[0]._id) : "");

  const baseSnapshot = useQuery(
    api.snapshots.GetSchemaSnapshot,
    open && agentTableId && effectiveId
      ? { agentTableId, snapshotId: effectiveId as Id<"SchemaSnapshots"> }
      : "skip"
  );

  const saveSnapshot = useMutation(api.snapshots.SaveSchemaSnapshot);
  const deleteSnapshot = useMutation(api.snapshots.DeleteSchemaSnapshot);

  const diff = useMemo(() => {
    if (!baseSnapshot) return null;
    const baseNodes = Array.isArray(baseSnapshot.nodes) ? baseSnapshot.nodes : [];
    return diffSchemas(baseNodes, addedNodes || []);
  }, [baseSnapshot, addedNodes]);

  const handleSaveSnapshot = async () => {
    if (!agentTableId) return;
    try {
      setSaving(true);
      const res = await saveSnapshot({
        agentTableId,
        nodes: addedNodes || [],
        edges: nodeEdges || [],
      });
      onVersionChange?.(res.version);
      setSelectedId(String(res.snapshotId));
      toast.success(`Saved snapshot v${res.version}`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to save snapshot");
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteSnapshot = async () => {
    if (!agentTableId || !effectiveId) return;
    try {
      setDeleting(true);
      await deleteSnapshot({
        agentTableId,
        snapshotId: effectiveId as Id<"SchemaSnapshots">,
      });
      setSelectedId("");
      toast.success("Snapshot deleted");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to delete snapshot");
    } finally {
      setDeleting(false);
    }
  };

  const handleCopy = async () => {
    if (!diff?.migrationSql) return;
    await navigator.clipboard.writeText(diff.migrationSql);
    setCopied(true);
    toast.success("Migration SQL copied");
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <>
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogTrigger asChild>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="h-8 px-2.5 text-xs gap-1.5 cursor-pointer"
          title="Schema Diff & Migration SQL"
        >
          {isAllowed ? (
            <GitCompareArrows className="h-3.5 w-3.5" />
          ) : (
            <Lock className="h-3.5 w-3.5 text-amber-400" />
          )}
          <span className="hidden md:inline">Diff</span>
          {!isAllowed && (
            <Badge className="bg-amber-400 text-black text-[9px] px-1 py-0 font-bold font-mono">
              PRO
            </Badge>
          )}
        </Button>
      </DialogTrigger>

      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-base">
            <GitCompareArrows className="h-4 w-4 text-primary" />
            <span>Schema Diff &amp; Migration</span>
          </DialogTitle>
          <DialogDescription className="text-xs">
            Compare your current canvas against any saved snapshot to generate SQL migration statements.
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <span className="text-xs text-muted-foreground shrink-0">Base:</span>
            <select
              value={effectiveId}
              onChange={(e) => setSelectedId(e.target.value)}
              disabled={!snapshots?.length}
              className="h-8 rounded-md border border-border bg-background px-2 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
            >
              {!snapshots?.length ? (
                <option value="">No snapshots yet</option>
              ) : (
                snapshots.map((s) => (
                  <option key={String(s._id)} value={String(s._id)}>
                    {s.label || `Snapshot v${s.version}`} ({s.nodeCount} nodes)
                  </option>
                ))
              )}
            </select>
          </div>

          <div className="flex items-center gap-2">
            {effectiveId && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={deleting || saving}
                onClick={handleDeleteSnapshot}
                title="Delete selected snapshot"
                aria-label="Delete selected snapshot"
                className="h-8 px-2.5 text-xs gap-1.5 text-rose-400 border-rose-500/30 hover:bg-rose-500/10 hover:text-rose-300 cursor-pointer"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">{deleting ? "Deleting..." : "Delete"}</span>
              </Button>
            )}
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={!agentTableId || saving || deleting}
              onClick={handleSaveSnapshot}
              className="h-8 text-xs gap-1.5 cursor-pointer"
            >
              <Save className="h-3.5 w-3.5" />
              <span>{saving ? "Saving..." : "Save Snapshot"}</span>
            </Button>
          </div>
        </div>

        {!snapshots ? (
          <p className="text-xs text-muted-foreground py-6 text-center">Loading snapshots...</p>
        ) : snapshots.length === 0 ? (
          <p className="text-xs text-muted-foreground py-6 text-center">
            Save a snapshot first, make edits on the canvas, and reopen Diff to generate migrations.
          </p>
        ) : !diff ? (
          <p className="text-xs text-muted-foreground py-6 text-center">Computing diff...</p>
        ) : (
          <div className="space-y-3">
            <div className="flex flex-wrap gap-2">
              <Badge variant="outline" className="text-[10px] font-mono border-emerald-500/30 text-emerald-400 bg-emerald-500/10">
                +{diff.addedTables.length} tables
              </Badge>
              <Badge variant="outline" className="text-[10px] font-mono border-rose-500/30 text-rose-400 bg-rose-500/10">
                -{diff.removedTables.length} tables
              </Badge>
              <Badge variant="outline" className="text-[10px] font-mono border-amber-500/30 text-amber-400 bg-amber-500/10">
                ~{diff.modifiedTables.length} modified
              </Badge>
              <Badge variant="outline" className="text-[10px] font-mono border-sky-500/30 text-sky-400 bg-sky-500/10">
                +{diff.addedIndexes.length} / -{diff.removedIndexes.length} indexes
              </Badge>
            </div>

            <div className="relative rounded-lg border border-border bg-zinc-950 overflow-hidden">
              <div className="flex items-center justify-between px-3 py-1.5 border-b border-border/60 bg-zinc-900/70">
                <span className="text-[11px] font-mono text-muted-foreground">migration.sql</span>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={handleCopy}
                  disabled={!diff.hasChanges}
                  className="h-6 px-2 text-[11px] gap-1 cursor-pointer"
                >
                  {copied ? <Check className="h-3 w-3 text-emerald-400" /> : <Copy className="h-3 w-3" />}
                  <span>{copied ? "Copied" : "Copy"}</span>
                </Button>
              </div>
              <pre className="p-3 text-xs font-mono text-zinc-200 max-h-[45vh] overflow-auto whitespace-pre-wrap">
                {diff.migrationSql}
              </pre>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
    <PlanUpgradeModal
      open={showUpgradeModal}
      onOpenChange={setShowUpgradeModal}
      featureKey="schema_diff"
      currentPlan={userPlan}
    />
    </>
  );
}
