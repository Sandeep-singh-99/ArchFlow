"use client";

import React, { useContext, useMemo, useState } from "react";
import { useReactFlow, type Edge, type Node } from "@xyflow/react";
import {
  AlertCircle,
  Database,
  Eye,
  EyeOff,
  FileCode2,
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
import { parseSqlOrPrismaToReactFlow } from "@/lib/sqlPrismaParser";
import { getAutoLayout } from "@/lib/autoLayout";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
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

interface NeonPreview {
  database: string;
  host: string;
  schemas: string[];
  nodes: Node[];
  edges: Edge[];
  tableCount: number;
  edgeCount: number;
  columnCount: number;
  enumCount?: number;
  customTypeCount?: number;
}

export default function SqlPrismaImportDialog({ activePlanFeatures }: Props) {
  const { addedNodes, setAddedNodes, nodeEdges, setNodeEdges } =
    useContext(WorkflowContext);
  const { userDetails } = useContext(UserDetailContext);
  const { has } = useAuth();
  const { fitView } = useReactFlow();
  const [open, setOpen] = useState(false);
  const [showUpgradeModal, setShowUpgradeModal] = useState(false);
  const [tab, setTab] = useState<"code" | "neon">("code");
  const [input, setInput] = useState("");
  const [mode, setMode] = useState<"replace" | "append">("append");

  const [neonUrl, setNeonUrl] = useState("");
  const [showUrl, setShowUrl] = useState(false);
  const [selectedSchema, setSelectedSchema] = useState<string>("all");
  const [isFetchingNeon, setIsFetchingNeon] = useState(false);
  const [neonError, setNeonError] = useState<string | null>(null);
  const [neonPreview, setNeonPreview] = useState<NeonPreview | null>(null);

  const userPlan = getUserPlanCode(userDetails, has);
  const isSqlAllowed = canAccessFeature("sql_prisma_import", userPlan, activePlanFeatures);
  const isNeonAllowed = canAccessFeature("live_db_sync", userPlan, activePlanFeatures);
  const isAllowed = isSqlAllowed || isNeonAllowed;
  const [lockedFeatureKey, setLockedFeatureKey] = useState<"sql_prisma_import" | "live_db_sync">("sql_prisma_import");

  const handleOpenChange = (next: boolean) => {
    if (next && !isAllowed) {
      setLockedFeatureKey("sql_prisma_import");
      notifyFeatureLocked("sql_prisma_import", userPlan);
      setShowUpgradeModal(true);
      return;
    }
    if (next && !isSqlAllowed && isNeonAllowed) {
      setTab("neon");
    }
    setOpen(next);
  };

  const handleTabChange = (next: string) => {
    if (next === "neon" && !isNeonAllowed) {
      setLockedFeatureKey("live_db_sync");
      notifyFeatureLocked("live_db_sync", userPlan);
      setShowUpgradeModal(true);
      return;
    }
    if (next === "code" && !isSqlAllowed) {
      setLockedFeatureKey("sql_prisma_import");
      notifyFeatureLocked("sql_prisma_import", userPlan);
      setShowUpgradeModal(true);
      return;
    }
    setTab(next as "code" | "neon");
  };

  const preview = useMemo(() => {
    if (!input.trim()) return null;
    return parseSqlOrPrismaToReactFlow(input);
  }, [input]);

  const applyNodesAndEdges = (incomingNodes: Node[], incomingEdges: Edge[]) => {
    if (mode === "append" && addedNodes && addedNodes.length > 0) {
      const maxY = Math.max(...addedNodes.map((n: Node) => n.position?.y || 0), 0);
      const yOffset = maxY + 300;
      const shifted = incomingNodes.map((n) => ({
        ...n,
        position: { x: n.position.x, y: n.position.y + yOffset },
      }));
      setAddedNodes([...addedNodes, ...shifted]);
      setNodeEdges([...(nodeEdges || []), ...incomingEdges]);
    } else {
      setAddedNodes(incomingNodes);
      setNodeEdges(incomingEdges);
    }
    setTimeout(() => fitView({ padding: 0.2, duration: 300 }), 100);
  };

  const handleImport = () => {
    if (!input.trim()) {
      toast.error("Paste SQL CREATE TABLE DDL or Prisma schema models first");
      return;
    }
    const parsed = parseSqlOrPrismaToReactFlow(input);
    if (parsed.tableCount === 0 && parsed.customTypeCount === 0) {
      toast.error("No SQL tables, Prisma models, or custom types found");
      return;
    }

    applyNodesAndEdges(parsed.nodes, parsed.edges);
    const typeLabel =
      parsed.customTypeCount > 0 ? `, ${parsed.customTypeCount} types` : "";
    toast.success(
      `Imported ${parsed.tableCount} tables${typeLabel} and ${parsed.edgeCount} relations (${parsed.format.toUpperCase()})`
    );
    setOpen(false);
    setInput("");
  };

  const handleFetchNeon = async (schemaOverride?: string) => {
    const trimmed = neonUrl.trim();
    if (!trimmed) {
      setNeonError("Paste your Neon PostgreSQL connection string first.");
      return;
    }

    const activeSchema = schemaOverride ?? selectedSchema;
    setIsFetchingNeon(true);
    setNeonError(null);

    try {
      const res = await fetch("/api/neon/introspect", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          connectionString: trimmed,
          schema: activeSchema === "all" ? undefined : activeSchema,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setNeonPreview(null);
        setNeonError(data?.error || "Failed to fetch schema from Neon.");
        return;
      }
      setNeonPreview(data as NeonPreview);
      if (data.tableCount === 0 && (data.customTypeCount || 0) === 0) {
        setNeonError("Connected, but no tables or custom types were found in the selected schema.");
      }
    } catch {
      setNeonPreview(null);
      setNeonError("Network error while connecting to Neon.");
    } finally {
      setIsFetchingNeon(false);
    }
  };

  const handleImportNeon = () => {
    if (!neonPreview || (neonPreview.tableCount === 0 && (neonPreview.customTypeCount || 0) === 0)) return;
    const laidOut = getAutoLayout(neonPreview.nodes, neonPreview.edges, {
      direction: "LR",
    });
    applyNodesAndEdges(laidOut.nodes as Node[], laidOut.edges as Edge[]);
    const typeLabel =
      neonPreview.customTypeCount && neonPreview.customTypeCount > 0
        ? `, ${neonPreview.customTypeCount} types`
        : "";
    toast.success(
      `Synced ${neonPreview.tableCount} tables${typeLabel} and ${neonPreview.edgeCount} relations from ${neonPreview.database}`
    );
    setOpen(false);
    setNeonUrl("");
    setNeonPreview(null);
    setNeonError(null);
    setSelectedSchema("all");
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
          title="Import SQL DDL, Prisma Schema, or Connect Neon DB"
        >
          {isAllowed ? (
            <FileCode2 className="h-3.5 w-3.5" />
          ) : (
            <Lock className="h-3.5 w-3.5 text-amber-400" />
          )}
          <span className="hidden md:inline">Import SQL / DB</span>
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
            {tab === "neon" ? (
              <Database className="h-4 w-4 text-emerald-500" />
            ) : (
              <FileCode2 className="h-4 w-4 text-primary" />
            )}
            <span>Import Schema to Canvas</span>
          </DialogTitle>
          <DialogDescription className="text-xs">
            Paste SQL/Prisma definitions or connect a Neon PostgreSQL database to auto-generate visual tables and relationships.
          </DialogDescription>
        </DialogHeader>

        <Tabs value={tab} onValueChange={handleTabChange} className="space-y-3">
          <TabsList className="grid w-full grid-cols-2">
            <TabsTrigger value="code" className="gap-1.5 text-xs cursor-pointer">
              {isSqlAllowed ? (
                <FileCode2 className="h-3.5 w-3.5" />
              ) : (
                <Lock className="h-3.5 w-3.5 text-amber-400" />
              )}
              SQL / Prisma
            </TabsTrigger>
            <TabsTrigger value="neon" className="gap-1.5 text-xs cursor-pointer">
              {isNeonAllowed ? (
                <Database className="h-3.5 w-3.5" />
              ) : (
                <Lock className="h-3.5 w-3.5 text-amber-400" />
              )}
              Connect Neon DB
            </TabsTrigger>
          </TabsList>

          <TabsContent value="code" className="space-y-3 mt-0">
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

              {preview && (preview.tableCount > 0 || preview.customTypeCount > 0) ? (
                <Badge
                  variant="outline"
                  className="text-[10px] font-mono border-emerald-500/30 text-emerald-400 bg-emerald-500/10"
                >
                  {preview.format.toUpperCase()}: {preview.tableCount} tables · {preview.edgeCount} rel
                  {preview.customTypeCount > 0 ? ` · ${preview.customTypeCount} types` : ""}
                </Badge>
              ) : preview ? (
                <Badge
                  variant="outline"
                  className="text-[10px] font-mono border-amber-500/30 text-amber-400 bg-amber-500/10"
                >
                  No tables or types detected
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
                disabled={!preview || (preview.tableCount === 0 && preview.customTypeCount === 0)}
                className="gap-1.5 cursor-pointer"
              >
                <Sparkles className="h-3.5 w-3.5" />
                <span>Generate Canvas</span>
              </Button>
            </div>
          </TabsContent>

          <TabsContent value="neon" className="space-y-3 mt-0">
            <div className="space-y-1.5">
              <Label htmlFor="neon-connection-url" className="text-xs font-medium">
                Neon Connection String
              </Label>
              <div className="flex gap-2">
                <div className="relative flex-1">
                  <Input
                    id="neon-connection-url"
                    type={showUrl ? "text" : "password"}
                    value={neonUrl}
                    onChange={(e) => {
                      setNeonUrl(e.target.value);
                      setNeonError(null);
                    }}
                    placeholder="postgresql://user:password@ep-xxx.aws.neon.tech/neondb?sslmode=require"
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
                  onClick={() => handleFetchNeon()}
                  disabled={isFetchingNeon || !neonUrl.trim()}
                  className="shrink-0 gap-1.5 cursor-pointer"
                >
                  {isFetchingNeon ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Database className="h-3.5 w-3.5" />
                  )}
                  <span>{isFetchingNeon ? "Fetching..." : "Fetch Schema"}</span>
                </Button>
              </div>
              <p className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                <ShieldCheck className="h-3.5 w-3.5 text-emerald-500 shrink-0" />
                <span>Read-only metadata scan — use a read-only DB role. Your connection string is never stored.</span>
              </p>
            </div>

            {neonError && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive"
              >
                <AlertCircle className="h-3.5 w-3.5 mt-0.5 shrink-0" />
                <span>{neonError}</span>
              </div>
            )}

            {neonPreview && (
              <div className="rounded-lg border border-border bg-muted/30 p-3 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-xs font-semibold truncate">{neonPreview.database}</p>
                    <p className="text-[11px] font-mono text-muted-foreground truncate">
                      {neonPreview.host}
                    </p>
                  </div>
                  <Badge
                    variant="outline"
                    className="text-[10px] font-mono border-emerald-500/30 text-emerald-500 bg-emerald-500/10"
                  >
                    {neonPreview.tableCount} tables · {neonPreview.columnCount} cols · {neonPreview.edgeCount} rel
                    {neonPreview.customTypeCount ? ` · ${neonPreview.customTypeCount} types` : ""}
                  </Badge>
                </div>

                {neonPreview.schemas.length > 1 && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[11px] text-muted-foreground mr-1">Schema:</span>
                    {["all", ...neonPreview.schemas].map((schemaName) => (
                      <button
                        key={schemaName}
                        type="button"
                        onClick={() => {
                          setSelectedSchema(schemaName);
                          handleFetchNeon(schemaName);
                        }}
                        disabled={isFetchingNeon}
                        className={`px-2 py-0.5 rounded-md border text-[11px] font-mono cursor-pointer transition-colors ${
                          selectedSchema === schemaName
                            ? "border-primary bg-primary/10 text-primary font-semibold"
                            : "border-border bg-card text-muted-foreground hover:text-foreground"
                        }`}
                      >
                        {schemaName}
                      </button>
                    ))}
                  </div>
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
                  onClick={handleImportNeon}
                  disabled={!neonPreview || (neonPreview.tableCount === 0 && (neonPreview.customTypeCount || 0) === 0)}
                  className="gap-1.5 cursor-pointer"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  <span>Visualize Schema</span>
                </Button>
              </div>
            </div>
          </TabsContent>
        </Tabs>
      </DialogContent>
    </Dialog>
    <PlanUpgradeModal
      open={showUpgradeModal}
      onOpenChange={setShowUpgradeModal}
      featureKey={lockedFeatureKey}
      currentPlan={userPlan}
    />
    </>
  );
}
