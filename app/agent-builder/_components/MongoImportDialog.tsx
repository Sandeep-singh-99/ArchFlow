"use client";

import React, { useContext, useState } from "react";
import { useReactFlow, type Edge, type Node } from "@xyflow/react";
import {
  AlertCircle,
  Database,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import { useAuth } from "@clerk/nextjs";
import { toast } from "sonner";
import { WorkflowContext } from "@/context/WorkflowContext";
import { UserDetailContext } from "@/context/UserDetailContext";
import { canAccessFeature, getUserPlanCode, notifyFeatureLocked } from "@/lib/planAccess";
import PlanUpgradeModal from "@/components/plans/PlanUpgradeModal";
import { getAutoLayout } from "@/lib/autoLayout";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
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

interface MongoPreview {
  database: string;
  host: string;
  truncated?: boolean;
  nodes: Node[];
  edges: Edge[];
  collectionCount: number;
  fieldCount: number;
  edgeCount: number;
  enumCount?: number;
  customTypeCount?: number;
}

export default function MongoImportDialog({ activePlanFeatures }: Props) {
  const { addedNodes, setAddedNodes, nodeEdges, setNodeEdges } =
    useContext(WorkflowContext);
  const { userDetails } = useContext(UserDetailContext);
  const { has } = useAuth();
  const { fitView } = useReactFlow();
  const [open, setOpen] = useState(false);
  const [showUpgradeModal, setShowUpgradeModal] = useState(false);
  const [mongoUrl, setMongoUrl] = useState("");
  const [showUrl, setShowUrl] = useState(false);
  const [mode, setMode] = useState<"replace" | "append">("append");
  const [isFetching, setIsFetching] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [preview, setPreview] = useState<MongoPreview | null>(null);

  const userPlan = getUserPlanCode(userDetails, has);
  // shortcut: reuses neon_db_sync PRO entitlement; split into mongo_db_sync if priced separately.
  const isAllowed = canAccessFeature("neon_db_sync", userPlan, activePlanFeatures);

  const handleOpenChange = (next: boolean) => {
    if (next && !isAllowed) {
      notifyFeatureLocked("neon_db_sync", userPlan);
      setShowUpgradeModal(true);
      return;
    }
    setOpen(next);
  };

  const handleFetch = async () => {
    const trimmed = mongoUrl.trim();
    if (!trimmed) {
      setError("Paste your MongoDB connection string first.");
      return;
    }

    setIsFetching(true);
    setError(null);

    try {
      const res = await fetch("/api/mongo/introspect", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ connectionString: trimmed }),
      });
      const data = await res.json();
      if (!res.ok) {
        setPreview(null);
        setError(data?.error || "Failed to fetch collections from MongoDB.");
        return;
      }
      setPreview(data as MongoPreview);
      if (data.collectionCount === 0) {
        setError("Connected, but no collections were found in this database.");
      }
    } catch {
      setPreview(null);
      setError("Network error while connecting to MongoDB.");
    } finally {
      setIsFetching(false);
    }
  };

  const handleImport = () => {
    if (!preview || preview.collectionCount === 0) return;
    const laidOut = getAutoLayout(preview.nodes, preview.edges, {
      direction: "LR",
    });

    if (mode === "append" && addedNodes && addedNodes.length > 0) {
      const maxY = Math.max(...addedNodes.map((n: Node) => n.position?.y || 0), 0);
      const yOffset = maxY + 300;
      const shifted = (laidOut.nodes as Node[]).map((n) => ({
        ...n,
        position: { x: n.position.x, y: n.position.y + yOffset },
      }));
      setAddedNodes([...addedNodes, ...shifted]);
      setNodeEdges([...(nodeEdges || []), ...(laidOut.edges as Edge[])]);
    } else {
      setAddedNodes(laidOut.nodes as Node[]);
      setNodeEdges(laidOut.edges as Edge[]);
    }

    const typeLabel =
      preview.customTypeCount && preview.customTypeCount > 0
        ? `, ${preview.customTypeCount} types`
        : "";
    toast.success(
      `Synced ${preview.collectionCount} collections${typeLabel} and ${preview.edgeCount} links from ${preview.database}`
    );
    setOpen(false);
    setMongoUrl("");
    setPreview(null);
    setError(null);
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
            title="Connect MongoDB & Fetch Collections"
          >
            {isAllowed ? (
              <Database className="h-3.5 w-3.5 text-emerald-500" />
            ) : (
              <Lock className="h-3.5 w-3.5 text-amber-400" />
            )}
            <span className="hidden md:inline">Connect MongoDB</span>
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
              <Database className="h-4 w-4 text-emerald-500" />
              <span>Connect MongoDB</span>
            </DialogTitle>
            <DialogDescription className="text-xs">
              Connect a MongoDB database to inspect collections, infer field types from validators and sample documents, and visualize references.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="mongo-connection-url" className="text-xs font-medium">
                MongoDB Connection URI
              </Label>
              <div className="flex gap-2">
                <div className="relative flex-1">
                  <Input
                    id="mongo-connection-url"
                    type={showUrl ? "text" : "password"}
                    value={mongoUrl}
                    onChange={(e) => {
                      setMongoUrl(e.target.value);
                      setError(null);
                    }}
                    placeholder="mongodb+srv://user:password@cluster0.mongodb.net/app_db"
                    className="pr-9 font-mono text-xs"
                    autoComplete="off"
                    spellCheck={false}
                  />
                  <button
                    type="button"
                    onClick={() => setShowUrl((prev) => !prev)}
                    aria-label={showUrl ? "Hide connection string" : "Show connection string"}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground cursor-pointer"
                  >
                    {showUrl ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                  </button>
                </div>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={handleFetch}
                  disabled={isFetching || !mongoUrl.trim()}
                  className="shrink-0 gap-1.5 cursor-pointer"
                >
                  {isFetching ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Database className="h-3.5 w-3.5" />
                  )}
                  <span>{isFetching ? "Fetching..." : "Fetch Schema"}</span>
                </Button>
              </div>
              <p className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                <ShieldCheck className="h-3.5 w-3.5 text-emerald-500 shrink-0" />
                <span>Read-only type inference. Document values and connection URIs are never stored.</span>
              </p>
            </div>

            {error && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive"
              >
                <AlertCircle className="h-3.5 w-3.5 mt-0.5 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            {preview && (
              <div className="rounded-lg border border-border bg-muted/30 p-3 space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-xs font-semibold truncate">{preview.database}</p>
                    <p className="text-[11px] font-mono text-muted-foreground truncate">
                      {preview.host}
                    </p>
                  </div>
                  <Badge
                    variant="outline"
                    className="text-[10px] font-mono border-emerald-500/30 text-emerald-500 bg-emerald-500/10"
                  >
                    {preview.collectionCount} collections · {preview.fieldCount} fields · {preview.edgeCount} links
                    {preview.customTypeCount ? ` · ${preview.customTypeCount} types` : ""}
                  </Badge>
                </div>
                {preview.truncated && (
                  <p className="text-[11px] text-amber-500">
                    Showing the first 60 collections in this database.
                  </p>
                )}
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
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

              <div className="flex justify-end gap-2">
                <Button type="button" variant="ghost" size="sm" onClick={() => setOpen(false)}>
                  Cancel
                </Button>
                <Button
                  type="button"
                  size="sm"
                  onClick={handleImport}
                  disabled={!preview || preview.collectionCount === 0}
                  className="gap-1.5 cursor-pointer"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  <span>Visualize Collections</span>
                </Button>
              </div>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      <PlanUpgradeModal
        open={showUpgradeModal}
        onOpenChange={setShowUpgradeModal}
        featureKey="neon_db_sync"
        currentPlan={userPlan}
      />
    </>
  );
}
