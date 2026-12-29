"use client";

import React, { useContext, useState } from "react";
import { useReactFlow, type Node } from "@xyflow/react";
import { WorkflowContext } from "@/context/WorkflowContext";
import {
  Table,
  Eye,
  Zap,
  Code2,
  BellElectric,
  ListFilter,
  FolderTree,
  FileJson,
  Compass,
  Share2,
  Boxes,
  ShieldCheck,
  ShieldAlert,
  GitMerge,
  StickyNote,
  Database,
  Type,
  Plus,
  Layers,
  ChevronDown,
  Menu,
  Shield,
  CreditCard,
  Package,
  Users,
  Bell,
  BarChart3,
  Sparkles,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { Badge } from "@/components/ui/badge";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import {
  DOMAIN_PRESETS,
  DomainPreset,
  DOMAIN_THEMES,
} from "@/lib/domainThemes";
import { toast } from "sonner";
import { UserDetailContext } from "@/context/UserDetailContext";
import { useAuth } from "@clerk/nextjs";
import { getUserPlanCode, canAccessFeature, notifyFeatureLocked } from "@/lib/planAccess";
import PlanUpgradeModal from "@/components/plans/PlanUpgradeModal";
import { getSchemaType } from "@/lib/schemaClassifier";
import type { Agent } from "@/types/AgentTypes";

export default function AgentToolsPanel({ agentDetail }: { agentDetail?: Agent }) {
  const isNoSql = getSchemaType(agentDetail) === "nosql";
  const { setAddedNodes, setSelectedNode } = useContext(WorkflowContext);
  const { screenToFlowPosition, getNodes, setCenter, getZoom } = useReactFlow();
  const [open, setOpen] = useState(false);
  const { userDetails } = useContext(UserDetailContext);
  const { has } = useAuth();
  const userPlan = getUserPlanCode(userDetails, has);
  const isAllowedDomain = canAccessFeature("domain_grouping", userPlan);
  const [showUpgradeModal, setShowUpgradeModal] = useState(false);

  const placeNode = (node: Omit<Node, "position">, prepend = false) => {
    const nodeW = typeof node.style?.width === "number" ? node.style.width : 280;
    const nodeH = typeof node.style?.height === "number" ? node.style.height : 180;
    const center = screenToFlowPosition({
      x: window.innerWidth / 2,
      y: window.innerHeight / 2,
    });
    const startX = Math.round(center.x - nodeW / 2);
    const startY = Math.round(center.y - nodeH / 2);
    const existing = getNodes();
    const gap = 28;
    const isFree = (x: number, y: number) =>
      !existing.some((n) => {
        const w = n.measured?.width ?? (typeof n.style?.width === "number" ? n.style.width : 280);
        const h = n.measured?.height ?? (typeof n.style?.height === "number" ? n.style.height : 180);
        return (
          x < n.position.x + w + gap &&
          x + nodeW + gap > n.position.x &&
          y < n.position.y + h + gap &&
          y + nodeH + gap > n.position.y
        );
      });

    let x = startX;
    let y = startY;
    const moved = !isFree(x, y);
    if (moved) {
      const stepX = nodeW + 40;
      const stepY = nodeH + 40;
      outer: for (let ring = 1; ring <= 8; ring++) {
        for (let dy = -ring; dy <= ring; dy++) {
          for (let dx = -ring; dx <= ring; dx++) {
            if (Math.abs(dx) !== ring && Math.abs(dy) !== ring) continue;
            const cx = startX + dx * stepX;
            const cy = startY + dy * stepY;
            if (isFree(cx, cy)) {
              x = cx;
              y = cy;
              break outer;
            }
          }
        }
      }
    }

    const created: Node = { ...node, position: { x, y }, selected: true };
    setAddedNodes((prev: Node[]) => {
      const unselected = (prev || []).map((n) => (n.selected ? { ...n, selected: false } : n));
      return prepend ? [created, ...unselected] : [...unselected, created];
    });
    setSelectedNode(created);
    if (moved) {
      void setCenter(x + nodeW / 2, y + nodeH / 2, { zoom: getZoom(), duration: 300 });
    }
    setOpen(false);
  };

  // SQL Nodes
  const addTableNode = () => {
    placeNode({
      id: `table-${Date.now()}`,
      type: "SqlTableNode",
      data: {
        label: "users",
        name: "users",
        schema: "public",
        columns: [
          { id: "col-1", name: "id", type: "UUID", isPk: true, isNullable: false },
        ],
        comment: "User accounts table",
      },
    });
  };

  const addViewNode = () => {
    placeNode({
      id: `view-${Date.now()}`,
      type: "SqlViewNode",
      data: {
        label: "v_active_users",
        name: "v_active_users",
        schema: "public",
        isMaterialized: false,
        query: "SELECT u.id, u.email, count(o.id) AS orders_count\nFROM users u\nLEFT JOIN orders o ON u.id = o.user_id\nGROUP BY u.id, u.email;",
        columns: ["id", "email", "orders_count"],
      },
    });
  };

  const addIndexNode = () => {
    placeNode({
      id: `index-${Date.now()}`,
      type: "SqlIndexNode",
      data: {
        label: "idx_users_email",
        name: "idx_users_email",
        tableName: "users",
        indexType: "B-TREE",
        columns: ["email ASC"],
        isUnique: true,
      },
    });
  };

  const addFunctionNode = () => {
    placeNode({
      id: `func-${Date.now()}`,
      type: "SqlFunctionNode",
      data: {
        label: "fn_calculate_discount",
        name: "fn_calculate_discount",
        language: "plpgsql",
        returnType: "NUMERIC",
        parameters: [
          { name: "p_user_id", type: "UUID" },
          { name: "p_total", type: "NUMERIC" },
        ],
      },
    });
  };

  const addTriggerNode = () => {
    placeNode({
      id: `trg-${Date.now()}`,
      type: "SqlTriggerNode",
      data: {
        label: "trg_update_timestamp",
        name: "trg_update_timestamp",
        tableName: "orders",
        timing: "BEFORE",
        events: ["UPDATE"],
        functionName: "set_updated_at()",
      },
    });
  };

  const addEnumNode = () => {
    placeNode({
      id: `enum-${Date.now()}`,
      type: "SqlEnumNode",
      data: {
        label: "order_status",
        name: "order_status",
        values: ["pending", "processing", "shipped", "delivered", "cancelled"],
      },
    });
  };

  // NoSQL Nodes
  const addCollectionNode = () => {
    placeNode({
      id: `collection-${Date.now()}`,
      type: "NosqlCollectionNode",
      data: {
        label: "customers",
        name: "customers",
        database: "store_db",
        shardKey: '{ _id: "hashed" }',
        fields: [
          { name: "_id", type: "ObjectId", required: true },
        ],
      },
    });
  };

  const addDocumentNode = () => {
    placeNode({
      id: `doc-${Date.now()}`,
      type: "NosqlDocumentNode",
      data: {
        label: "UserProfileDoc",
        name: "UserProfileDoc",
        collectionName: "customers",
        sampleJson: JSON.stringify(
          {
            preferences: { theme: "dark", currency: "USD" },
            auth: { mfa_enabled: true },
            tags: ["vip", "early_adopter"],
          },
          null,
          2
        ),
      },
    });
  };

  const addNosqlIndexNode = () => {
    placeNode({
      id: `nosql-idx-${Date.now()}`,
      type: "NosqlIndexNode",
      data: {
        label: "idx_cust_email_unique",
        name: "idx_cust_email_unique",
        collectionName: "customers",
        indexType: "Compound",
        keys: ["email: 1", "tenant_id: 1"],
        isUnique: true,
        isSparse: false,
        ttlSeconds: undefined,
      },
    });
  };

  const addReferenceNode = () => {
    placeNode({
      id: `ref-${Date.now()}`,
      type: "NosqlReferenceNode",
      data: {
        label: "Cust_Order_Rel",
        name: "Cust_Order_Rel",
        fromCollection: "orders",
        fromField: "customer_id",
        toCollection: "customers",
        toField: "_id",
        cardinality: "1:N",
        refType: "ObjectId Reference",
      },
    });
  };

  const addEmbeddedNode = () => {
    placeNode({
      id: `embed-${Date.now()}`,
      type: "NosqlEmbeddedNode",
      data: {
        label: "ShippingAddress",
        name: "ShippingAddress",
        parentSchema: "OrderDocument",
        isArray: false,
        fields: [
          { name: "street", type: "String" },
          { name: "city", type: "String" },
          { name: "postalCode", type: "String" },
          { name: "country", type: "String" },
        ],
      },
    });
  };

  const addValidationNode = () => {
    placeNode({
      id: `validator-${Date.now()}`,
      type: "NosqlValidationNode",
      data: {
        label: "CustomerValidator",
        name: "CustomerValidator",
        collectionName: "customers",
        validationLevel: "strict",
        validationAction: "error",
        requiredFields: ["_id", "name", "email"],
        rulesSummary: "email matches standard RFC regex, status in ['active', 'inactive']",
      },
    });
  };


  const addPolicyNode = () => {
    placeNode({
      id: `policy-${Date.now()}`,
      type: "SqlPolicyNode",
      data: {
        label: "users_own_rows",
        name: "users_own_rows",
        tableName: "users",
        command: "SELECT",
        role: "authenticated",
        usingExpr: "auth.uid() = user_id",
        checkExpr: "",
      },
    });
  };

  const addPipelineNode = () => {
    placeNode({
      id: `pipeline-${Date.now()}`,
      type: "NosqlPipelineNode",
      data: {
        label: "orders_summary",
        name: "orders_summary",
        collectionName: "orders",
        stages: ["$match", "$lookup", "$group"],
      },
    });
  };

  // Domain Containers
  const addDomainNode = (preset?: DomainPreset) => {
    if (!isAllowedDomain) {
      setOpen(false);
      notifyFeatureLocked("domain_grouping", userPlan);
      setShowUpgradeModal(true);
      return;
    }
    const name = preset?.name || "Custom Domain";
    const theme = preset?.theme || "indigo";
    const description = preset?.description || "Domain subgraph boundary container";
    const icon = preset?.icon || "Layers";

    // Group container nodes MUST be placed at start of array in React Flow
    placeNode(
      {
        id: `domain-${Date.now()}`,
        type: "DomainGroupNode",
        style: { width: 560, height: 380 },
        data: {
          label: name,
          name: name,
          description,
          colorTheme: theme,
          icon,
          isDomainGroup: true,
        },
      },
      true
    );
  };

  // Shared Nodes
  const addNoteNode = () => {
    placeNode({
      id: `note-${Date.now()}`,
      type: "DbNoteNode",
      data: {
        label: "Architecture Note",
        text: "Database Note:\n• Primary cluster runs on Aurora PostgreSQL / MongoDB 7.\n• Foreign keys use CASCADE on delete for audit trails.",
        color: "yellow",
      },
    });
  };

  const addSchemaNode = () => {
    placeNode({
      id: `schema-${Date.now()}`,
      type: "DbSchemaNode",
      data: {
        label: "ecommerce_db",
        name: "ecommerce_db",
        engine: "PostgreSQL 16",
        charset: "UTF-8",
        collation: "en_US.UTF-8",
      },
    });
  };

  const addTextNode = () => {
    placeNode({
      id: `text-${Date.now()}`,
      type: "TextNode",
      data: {
        label: "Text Annotation",
        text: "Database Architecture Notes & Annotations",
        fontSize: "base",
        color: "default",
        hasBackground: false,
      },
    });
  };

  const getPresetIcon = (iconName: string) => {
    switch (iconName) {
      case "Shield":
        return <Shield className="h-4 w-4" />;
      case "CreditCard":
        return <CreditCard className="h-4 w-4" />;
      case "Package":
        return <Package className="h-4 w-4" />;
      case "Users":
        return <Users className="h-4 w-4" />;
      case "Bell":
        return <Bell className="h-4 w-4" />;
      case "BarChart3":
        return <BarChart3 className="h-4 w-4" />;
      default:
        return <Layers className="h-4 w-4" />;
    }
  };

  return (
    <div className="bg-card/95 backdrop-blur-md border border-border/80 p-1 rounded-xl shadow-xl flex items-center">
      <DropdownMenu open={open} onOpenChange={setOpen}>
        <Tooltip>
          <TooltipTrigger asChild>
            <DropdownMenuTrigger asChild>
              <Button
                variant="ghost"
                size="icon"
                className="h-8 w-8 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted/80 active:scale-95 transition-all cursor-pointer"
                aria-label="Add database objects"
              >
                <Menu className="h-4 w-4" />
              </Button>
            </DropdownMenuTrigger>
          </TooltipTrigger>
          <TooltipContent side="right" className="text-xs font-medium">
            Add Database Objects & Domains
          </TooltipContent>
        </Tooltip>

        <DropdownMenuContent
          align="start"
          side="bottom"
          sideOffset={8}
          className="w-[370px] p-2 shadow-2xl border-border bg-card/98 backdrop-blur-xl rounded-xl z-50 animate-in fade-in zoom-in-95 max-h-[85vh] overflow-y-auto"
        >
          <Tabs key={isNoSql ? "nosql" : "sql"} defaultValue={isNoSql ? "nosql" : "sql"} className="w-full">
            <TabsList className="grid grid-cols-3 mb-2 h-8 p-0.5 bg-muted/60">
              {!isNoSql ? (
                <TabsTrigger value="sql" className="text-xs font-semibold py-1">
                  SQL
                </TabsTrigger>
              ) : (
                <TabsTrigger value="nosql" className="text-xs font-semibold py-1">
                  NoSQL
                </TabsTrigger>
              )}
              <TabsTrigger value="domains" className="text-xs font-semibold py-1 text-emerald-600 dark:text-emerald-400">
                Domains
              </TabsTrigger>
              <TabsTrigger value="shared" className="text-xs font-semibold py-1">
                Shared
              </TabsTrigger>
            </TabsList>

            {/* SQL NODES */}
            {!isNoSql && <TabsContent value="sql" className="space-y-1 focus-visible:outline-none">
              <DropdownMenuLabel className="text-[10px] font-mono uppercase tracking-wider text-muted-foreground px-2 py-0.5">
                Relational Objects
              </DropdownMenuLabel>

              <DropdownMenuItem
                onClick={addTableNode}
                className="flex items-center gap-3 p-2 rounded-lg cursor-pointer hover:bg-muted transition-colors"
              >
                <div className="p-2 rounded-md bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 shrink-0">
                  <Table className="h-4 w-4" />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className="font-semibold text-xs text-foreground">Table</span>
                    <Badge variant="outline" className="text-[9px] px-1 py-0 h-3.5 border-emerald-500/30 text-emerald-600 dark:text-emerald-400 bg-emerald-500/10">
                      Essential
                    </Badge>
                  </div>
                  <div className="text-[11px] text-muted-foreground truncate">
                    Columns, data types, PK, FK, constraints
                  </div>
                </div>
              </DropdownMenuItem>

              <DropdownMenuItem
                onClick={addViewNode}
                className="flex items-center gap-3 p-2 rounded-lg cursor-pointer hover:bg-muted transition-colors"
              >
                <div className="p-2 rounded-md bg-cyan-500/15 text-cyan-600 dark:text-cyan-400 shrink-0">
                  <Eye className="h-4 w-4" />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="font-semibold text-xs text-foreground">View</div>
                  <div className="text-[11px] text-muted-foreground truncate">
                    Virtual table defined by a query
                  </div>
                </div>
              </DropdownMenuItem>

              <DropdownMenuItem
                onClick={addIndexNode}
                className="flex items-center gap-3 p-2 rounded-lg cursor-pointer hover:bg-muted transition-colors"
              >
                <div className="p-2 rounded-md bg-violet-500/15 text-violet-600 dark:text-violet-400 shrink-0">
                  <Zap className="h-4 w-4" />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="font-semibold text-xs text-foreground">Index</div>
                  <div className="text-[11px] text-muted-foreground truncate">
                    B-Tree, Hash, GIN, unique index specs
                  </div>
                </div>
              </DropdownMenuItem>

              <DropdownMenuItem
                onClick={addFunctionNode}
                className="flex items-center gap-3 p-2 rounded-lg cursor-pointer hover:bg-muted transition-colors"
              >
                <div className="p-2 rounded-md bg-amber-500/15 text-amber-600 dark:text-amber-400 shrink-0">
                  <Code2 className="h-4 w-4" />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="font-semibold text-xs text-foreground">Stored Function</div>
                  <div className="text-[11px] text-muted-foreground truncate">
                    PL/pgSQL or SQL procedures and routines
                  </div>
                </div>
              </DropdownMenuItem>

              <DropdownMenuItem
                onClick={addTriggerNode}
                className="flex items-center gap-3 p-2 rounded-lg cursor-pointer hover:bg-muted transition-colors"
              >
                <div className="p-2 rounded-md bg-rose-500/15 text-rose-600 dark:text-rose-400 shrink-0">
                  <BellElectric className="h-4 w-4" />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="font-semibold text-xs text-foreground">Trigger</div>
                  <div className="text-[11px] text-muted-foreground truncate">
                    Event-driven database triggers (INSERT, UPDATE)
                  </div>
                </div>
              </DropdownMenuItem>

              <DropdownMenuItem
                onClick={addPolicyNode}
                className="flex items-center gap-3 p-2 rounded-lg cursor-pointer hover:bg-muted transition-colors"
              >
                <div className="p-2 rounded-md bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 shrink-0">
                  <ShieldAlert className="h-4 w-4" />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="font-semibold text-xs text-foreground">RLS Policy</div>
                  <div className="text-[11px] text-muted-foreground truncate">
                    Row-level security rules per table & role
                  </div>
                </div>
              </DropdownMenuItem>
            </TabsContent>}

            {/* NOSQL NODES */}
            {isNoSql && <TabsContent value="nosql" className="space-y-1 focus-visible:outline-none">
                            <DropdownMenuLabel className="text-[10px] font-mono uppercase tracking-wider text-muted-foreground px-2 py-0.5">
                Document & NoSQL Objects
              </DropdownMenuLabel>

              <DropdownMenuItem
                onClick={addCollectionNode}
                className="flex items-center gap-3 p-2 rounded-lg cursor-pointer hover:bg-muted transition-colors"
              >
                <div className="p-2 rounded-md bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 shrink-0">
                  <FolderTree className="h-4 w-4" />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className="font-semibold text-xs text-foreground">Collection</span>
                    <Badge variant="outline" className="text-[9px] px-1 py-0 h-3.5 border-emerald-500/30 text-emerald-600 dark:text-emerald-400 bg-emerald-500/10">
                      Core
                    </Badge>
                  </div>
                  <div className="text-[11px] text-muted-foreground truncate">
                    MongoDB / Document Store schema definition
                  </div>
                </div>
              </DropdownMenuItem>

              <DropdownMenuItem
                onClick={addDocumentNode}
                className="flex items-center gap-3 p-2 rounded-lg cursor-pointer hover:bg-muted transition-colors"
              >
                <div className="p-2 rounded-md bg-blue-500/15 text-blue-600 dark:text-blue-400 shrink-0">
                  <FileJson className="h-4 w-4" />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="font-semibold text-xs text-foreground">Document Schema</div>
                  <div className="text-[11px] text-muted-foreground truncate">
                    Document structure and key-value templates
                  </div>
                </div>
              </DropdownMenuItem>

              <DropdownMenuItem
                onClick={addNosqlIndexNode}
                className="flex items-center gap-3 p-2 rounded-lg cursor-pointer hover:bg-muted transition-colors"
              >
                <div className="p-2 rounded-md bg-violet-500/15 text-violet-600 dark:text-violet-400 shrink-0">
                  <Compass className="h-4 w-4" />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="font-semibold text-xs text-foreground">NoSQL Index</div>
                  <div className="text-[11px] text-muted-foreground truncate">
                    Compound, TTL, Geospatial, and Text indexes
                  </div>
                </div>
              </DropdownMenuItem>

              <DropdownMenuItem
                onClick={addReferenceNode}
                className="flex items-center gap-3 p-2 rounded-lg cursor-pointer hover:bg-muted transition-colors"
              >
                <div className="p-2 rounded-md bg-sky-500/15 text-sky-600 dark:text-sky-400 shrink-0">
                  <Share2 className="h-4 w-4" />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="font-semibold text-xs text-foreground">Reference</div>
                  <div className="text-[11px] text-muted-foreground truncate">
                    Link documents between collections (1:1, 1:N, N:M)
                  </div>
                </div>
              </DropdownMenuItem>

              <DropdownMenuItem
                onClick={addEmbeddedNode}
                className="flex items-center gap-3 p-2 rounded-lg cursor-pointer hover:bg-muted transition-colors"
              >
                <div className="p-2 rounded-md bg-fuchsia-500/15 text-fuchsia-600 dark:text-fuchsia-400 shrink-0">
                  <Boxes className="h-4 w-4" />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="font-semibold text-xs text-foreground">Embedded Object</div>
                  <div className="text-[11px] text-muted-foreground truncate">
                    Nested objects and arrays inside documents
                  </div>
                </div>
              </DropdownMenuItem>

              <DropdownMenuItem
                onClick={addValidationNode}
                className="flex items-center gap-3 p-2 rounded-lg cursor-pointer hover:bg-muted transition-colors"
              >
                <div className="p-2 rounded-md bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 shrink-0">
                  <ShieldCheck className="h-4 w-4" />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="font-semibold text-xs text-foreground">Validation Schema</div>
                  <div className="text-[11px] text-muted-foreground truncate">
                    Document field types and validation rules
                  </div>
                </div>
              </DropdownMenuItem>

              <DropdownMenuItem
                onClick={addPipelineNode}
                className="flex items-center gap-3 p-2 rounded-lg cursor-pointer hover:bg-muted transition-colors"
              >
                <div className="p-2 rounded-md bg-orange-500/15 text-orange-600 dark:text-orange-400 shrink-0">
                  <GitMerge className="h-4 w-4" />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="font-semibold text-xs text-foreground">Aggregation Pipeline</div>
                  <div className="text-[11px] text-muted-foreground truncate">
                    $match → $lookup → $group stages
                  </div>
                </div>
              </DropdownMenuItem>
            </TabsContent>}

            {/* DOMAIN SUBGRAPH CONTAINERS */}
            <TabsContent value="domains" className="space-y-1 focus-visible:outline-none">
              <DropdownMenuLabel className="text-[10px] font-mono uppercase tracking-wider text-muted-foreground px-2 py-0.5">
                Domain Subgraph Container
              </DropdownMenuLabel>

              <DropdownMenuItem
                onClick={() => addDomainNode()}
                className="flex items-center gap-3 p-2 rounded-lg cursor-pointer hover:bg-muted transition-colors"
              >
                <div className="p-2 rounded-md bg-indigo-500/15 text-indigo-500 shrink-0 border border-indigo-500/30">
                  <Layers className="h-4 w-4" />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className="font-semibold text-xs text-foreground">
                      Custom Domain Container
                    </span>
                    <Badge
                      variant="outline"
                      className="text-[8.5px] px-1 py-0 h-3.5 font-mono border-indigo-500/30 text-indigo-400 bg-indigo-500/10"
                    >
                      Container
                    </Badge>
                  </div>
                  <div className="text-[11px] text-muted-foreground truncate">
                    Colored boundary container for grouping related tables
                  </div>
                </div>
              </DropdownMenuItem>
            </TabsContent>

            {/* SHARED NODES */}
            <TabsContent value="shared" className="space-y-1 focus-visible:outline-none">
              <DropdownMenuLabel className="text-[10px] font-mono uppercase tracking-wider text-muted-foreground px-2 py-0.5">
                Diagram & Organization
              </DropdownMenuLabel>

              <DropdownMenuItem
                onClick={addNoteNode}
                className="flex items-center gap-3 p-2 rounded-lg cursor-pointer hover:bg-muted transition-colors"
              >
                <div className="p-2 rounded-md bg-amber-500/15 text-amber-600 dark:text-amber-400 shrink-0">
                  <StickyNote className="h-4 w-4" />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="font-semibold text-xs text-foreground">Note</div>
                  <div className="text-[11px] text-muted-foreground truncate">
                    Add explanations, caveats, and documentation
                  </div>
                </div>
              </DropdownMenuItem>

              <DropdownMenuItem
                onClick={addSchemaNode}
                className="flex items-center gap-3 p-2 rounded-lg cursor-pointer hover:bg-muted transition-colors"
              >
                <div className="p-2 rounded-md bg-blue-500/15 text-blue-600 dark:text-blue-400 shrink-0">
                  <Database className="h-4 w-4" />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="font-semibold text-xs text-foreground">Database / Schema</div>
                  <div className="text-[11px] text-muted-foreground truncate">
                    Group objects by database or namespace
                  </div>
                </div>
              </DropdownMenuItem>

              <DropdownMenuItem
                onClick={addEnumNode}
                className="flex items-center gap-3 p-2 rounded-lg cursor-pointer hover:bg-muted transition-colors"
              >
                <div className="p-2 rounded-md bg-fuchsia-500/15 text-fuchsia-600 dark:text-fuchsia-400 shrink-0">
                  <ListFilter className="h-4 w-4" />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="font-semibold text-xs text-foreground">Enum Type</div>
                  <div className="text-[11px] text-muted-foreground truncate">
                    Custom enumerated types (SQL & NoSQL)
                  </div>
                </div>
              </DropdownMenuItem>

              <DropdownMenuItem
                onClick={addTextNode}
                className="flex items-center gap-3 p-2 rounded-lg cursor-pointer hover:bg-muted transition-colors"
              >
                <div className="p-2 rounded-md bg-zinc-500/15 text-zinc-600 dark:text-zinc-400 shrink-0">
                  <Type className="h-4 w-4" />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="font-semibold text-xs text-foreground">Text Label</div>
                  <div className="text-[11px] text-muted-foreground truncate">
                    Free-floating text, titles, and annotations
                  </div>
                </div>
              </DropdownMenuItem>
            </TabsContent>
          </Tabs>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}
