"use client";

import React, { useContext, useMemo, useState } from "react";
import { useReactFlow, type Node } from "@xyflow/react";
import { FileCode2, Lock, Sparkles } from "lucide-react";
import { useAuth } from "@clerk/nextjs";
import { toast } from "sonner";
import { WorkflowContext } from "@/context/WorkflowContext";
import { UserDetailContext } from "@/context/UserDetailContext";
import { canAccessFeature, getUserPlanCode, notifyFeatureLocked } from "@/lib/planAccess";
import PlanUpgradeModal from "@/components/plans/PlanUpgradeModal";
import { parseSqlOrPrismaToReactFlow } from "@/lib/sqlPrismaParser";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";

interface Props {
  activePlanFeatures?: string[];
}

export default function SqlPrismaImportDialog({ activePlanFeatures }: Props) {
  const { addedNodes, setAddedNodes, nodeEdges, setNodeEdges } =
    useContext(WorkflowContext);
  const { userDetails } = useContext(UserDetailContext);
  const { has } = useAuth();
  const { fitView } = useReactFlow();
  const [open, setOpen] = useState(false);
  const [showUpgradeModal, setShowUpgradeModal] = useState(false);
  const [input, setInput] = useState("");
  const [mode, setMode] = useState<"replace" | "append">("append");

  const userPlan = getUserPlanCode(userDetails, has);
  const isAllowed = canAccessFeature("sql_prisma_import", userPlan, activePlanFeatures);

  const handleOpenChange = (next: boolean) => {
    if (next && !isAllowed) {
      notifyFeatureLocked("sql_prisma_import", userPlan);
      setShowUpgradeModal(true);
      return;
    }
    setOpen(next);
  };

  const preview = useMemo(() => {
    if (!input.trim()) return null;
    return parseSqlOrPrismaToReactFlow(input);
  }, [input]);

  const handleImport = () => {
    if (!input.trim()) {
      toast.error("Paste SQL CREATE TABLE DDL or Prisma schema models first");
      return;
    }
    const parsed = parseSqlOrPrismaToReactFlow(input);
    if (parsed.tableCount === 0) {
      toast.error("No SQL tables or Prisma models found");
      return;
    }

    if (mode === "append" && addedNodes && addedNodes.length > 0) {
      const maxY = Math.max(...addedNodes.map((n: Node) => n.position?.y || 0), 0);
      const yOffset = maxY + 300;
      const shifted = parsed.nodes.map((n) => ({
        ...n,
        position: { x: n.position.x, y: n.position.y + yOffset },
      }));
      setAddedNodes([...addedNodes, ...shifted]);
      setNodeEdges([...(nodeEdges || []), ...parsed.edges]);
    } else {
      setAddedNodes(parsed.nodes);
      setNodeEdges(parsed.edges);
    }

    toast.success(
      `Imported ${parsed.tableCount} tables and ${parsed.edgeCount} relations (${parsed.format.toUpperCase()})`
    );
    setOpen(false);
    setInput("");
    setTimeout(() => fitView({ padding: 0.2, duration: 300 }), 100);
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
          title="Import SQL DDL or Prisma Schema"
        >
          {isAllowed ? (
            <FileCode2 className="h-3.5 w-3.5" />
          ) : (
            <Lock className="h-3.5 w-3.5 text-amber-400" />
          )}
          <span className="hidden md:inline">Import SQL</span>
          {!isAllowed && (
            <Badge className="bg-amber-400 text-black text-[9px] px-1 py-0 font-bold font-mono">
              PRO
            </Badge>
          )}
        </Button>
      </DialogTrigger>

      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-base">
            <FileCode2 className="h-4 w-4 text-primary" />
            <span>Import SQL DDL / Prisma Schema</span>
          </DialogTitle>
          <DialogDescription className="text-xs">
            Paste <code className="font-mono">CREATE TABLE</code> statements or <code className="font-mono">schema.prisma</code> models to generate visual tables and foreign-key edges.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3">
          <Textarea
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder={`CREATE TABLE users (\n  id UUID PRIMARY KEY,\n  email VARCHAR(255) UNIQUE NOT NULL\n);\n\n-- or Prisma:\nmodel Post {\n  id Int @id\n  authorId String\n  author User @relation(fields: [authorId], references: [id])\n}`}
            className="min-h-[220px] font-mono text-xs"
          />

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center rounded-lg border border-border p-0.5 bg-muted/40 text-xs">
              {(["append", "replace"] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setMode(m)}
                  className={`px-2.5 py-1 rounded-md capitalize cursor-pointer transition-colors ${
                    mode === m
                      ? "bg-card text-foreground font-semibold shadow-xs"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {m}
                </button>
              ))}
            </div>

            {preview && preview.tableCount > 0 ? (
              <Badge
                variant="outline"
                className="text-[10px] font-mono border-emerald-500/30 text-emerald-400 bg-emerald-500/10"
              >
                {preview.format.toUpperCase()}: {preview.tableCount} tables · {preview.edgeCount} rel
              </Badge>
            ) : preview ? (
              <Badge
                variant="outline"
                className="text-[10px] font-mono border-amber-500/30 text-amber-400 bg-amber-500/10"
              >
                No tables detected
              </Badge>
            ) : null}
          </div>

          <div className="flex justify-end gap-2 pt-1">
            <Button type="button" variant="ghost" size="sm" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button
              type="button"
              size="sm"
              onClick={handleImport}
              disabled={!preview || preview.tableCount === 0}
              className="gap-1.5 cursor-pointer"
            >
              <Sparkles className="h-3.5 w-3.5" />
              <span>Generate Canvas</span>
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
    <PlanUpgradeModal
      open={showUpgradeModal}
      onOpenChange={setShowUpgradeModal}
      featureKey="sql_prisma_import"
      currentPlan={userPlan}
    />
    </>
  );
}
