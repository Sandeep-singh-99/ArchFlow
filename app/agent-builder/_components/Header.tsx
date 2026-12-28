"use client";

import dynamic from "next/dynamic";
import { useContext, useState } from "react";
import { useReactFlow } from "@xyflow/react";
import { useQuery } from "convex/react";
import { useAuth } from "@clerk/nextjs";
import { api } from "@/convex/_generated/api";
import { UserDetailContext } from "@/context/UserDetailContext";
import { getUserPlanCode } from "@/lib/planAccess";
import { archFlowDocument, archFlowFilename, visualDiagram } from "@/lib/archFlowDocument";
import { Agent } from "@/types/AgentTypes";
import {
  ChevronLeft,
  Workflow,
  Database,
  Boxes,
} from "lucide-react";
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { getSchemaType } from "@/lib/schemaClassifier";

const SqlExportDialog = dynamic(() => import("./SqlExportDialog"), {
  ssr: false,
  loading: () => <div className="h-8 w-28 rounded-md bg-muted/30 animate-pulse" />,
});

const ExportImageDialog = dynamic(() => import("./ExportImageDialog"), {
  ssr: false,
  loading: () => <div className="h-8 w-24 rounded-md bg-muted/30 animate-pulse" />,
});

const CascadeSimulatorDialog = dynamic(
  () => import("./CascadeSimulatorDialog"),
  {
    ssr: false,
    loading: () => <div className="h-8 w-24 rounded-md bg-muted/30 animate-pulse" />,
  }
);

const MermaidImportDialog = dynamic(() => import("./MermaidImportDialog"), {
  ssr: false,
  loading: () => <div className="h-8 w-24 rounded-md bg-muted/30 animate-pulse" />,
});

const MermaidExportDialog = dynamic(() => import("./MermaidExportDialog"), {
  ssr: false,
  loading: () => <div className="h-8 w-24 rounded-md bg-muted/30 animate-pulse" />,
});

const ShareProjectDialog = dynamic(() => import("./ShareProjectDialog"), {
  ssr: false,
  loading: () => <div className="h-8 w-20 rounded-md bg-muted/30 animate-pulse" />,
});

const SchemaHealthDialog = dynamic(() => import("./SchemaHealthDialog"), {
  ssr: false,
  loading: () => <div className="h-8 w-20 rounded-md bg-muted/30 animate-pulse" />,
});

const SchemaDiffDialog = dynamic(() => import("./SchemaDiffDialog"), {
  ssr: false,
  loading: () => <div className="h-8 w-16 rounded-md bg-muted/30 animate-pulse" />,
});

const SqlPrismaImportDialog = dynamic(() => import("./SqlPrismaImportDialog"), {
  ssr: false,
  loading: () => <div className="h-8 w-24 rounded-md bg-muted/30 animate-pulse" />,
});

const MongoImportDialog = dynamic(() => import("./MongoImportDialog"), {
  ssr: false,
  loading: () => <div className="h-8 w-28 rounded-md bg-muted/30 animate-pulse" />,
});

type Props = {
  agentDetail: Agent | undefined;
  onVersionChange?: (version: number) => void;
};

export default function Header({ agentDetail, onVersionChange }: Props) {
  const { toObject } = useReactFlow();
  const [published, setPublished] = useState(agentDetail?.published);
  const { userDetails } = useContext(UserDetailContext);
  const { has } = useAuth();
  const activePlans = useQuery(api.plans.GetActivePlans, {});
  const userPlan = getUserPlanCode(userDetails, has);

  // Match the user's active PlanTable record so admin plan feature edits take effect live
  const matchedPlan = activePlans?.find((p) => {
    if (userDetails?.subscriptionPlanId && String(p._id) === String(userDetails.subscriptionPlanId)) {
      return true;
    }
    const rawSub = String(userDetails?.subscription || "").trim().toLowerCase();
    const code = p.planCode.trim().toLowerCase();
    return (rawSub && code === rawSub) || code === userPlan;
  });
  const activePlanFeatures = matchedPlan?.features;

  function downloadDiagram() {
    if (!agentDetail) return;
    const { nodes, edges, viewport } = toObject();
    const diagram = visualDiagram({ ...agentDetail, nodes, edges, viewport });
    const payload = archFlowDocument(diagram, window.location.origin);
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = archFlowFilename(diagram.projectName);
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  }

  const schemaType = getSchemaType(agentDetail);
  const isNoSql = schemaType === "nosql";

  return (
    <div className="w-full px-4 py-2.5 border-b border-border bg-background/90 backdrop-blur flex items-center justify-between">
      <div className="flex items-center gap-3">
        <Link
          href="/dashboard"
          className="p-1 rounded-lg hover:bg-muted text-muted-foreground hover:text-foreground transition-colors"
          title="Back to Dashboard"
        >
          <ChevronLeft className="h-5 w-5" />
        </Link>
        <div className="h-4 w-px bg-border" />
        <div className="flex items-center gap-2">
          <Workflow className="h-4 w-4 text-primary" />
          <h2 className="font-bold text-sm text-foreground">
            {agentDetail?.name || "Database Schema Studio"}
          </h2>
          <Badge
            variant="outline"
            className={`text-[10px] font-mono hidden sm:inline-flex items-center gap-1 py-0 px-2 font-medium ${
              isNoSql
                ? "border-emerald-500/30 text-emerald-400 bg-emerald-500/10"
                : "border-[#ffdf27]/30 text-[#ffee72] bg-[#ffc507]/10"
            }`}
          >
            {isNoSql ? (
              <Boxes className="h-3 w-3 text-emerald-400" />
            ) : (
              <Database className="h-3 w-3 text-[#ffdf27]" />
            )}
            <span>{isNoSql ? "NoSQL Document" : "SQL Relational"}</span>
          </Badge>
        </div>
      </div>

      <div className="flex items-center gap-2 sm:gap-2.5">
        {/* 0. Schema Health (SQL & NoSQL), Diff & SQL/Prisma Import (SQL only) */}
        <SchemaHealthDialog isNoSql={isNoSql} activePlanFeatures={activePlanFeatures} />
        {!isNoSql && (
          <SchemaDiffDialog
            agentDetail={agentDetail}
            onVersionChange={onVersionChange}
            activePlanFeatures={activePlanFeatures}
          />
        )}
        {!isNoSql && <SqlPrismaImportDialog activePlanFeatures={activePlanFeatures} />}
        {isNoSql && <MongoImportDialog activePlanFeatures={activePlanFeatures} />}

        {/* 1. Share Preview Link & Live Analytics */}
        <ShareProjectDialog
          agentDetail={agentDetail}
          published={published}
          onSharingChange={setPublished}
          onDownload={downloadDiagram}
        />

        {/* 2. Real SQL & NoSQL DDL Exporter (Free & All tiers) */}
        <SqlExportDialog agentDetail={agentDetail} />

        {/* 3. Export High-Res Image (PNG/SVG) (Free & All tiers) */}
        <ExportImageDialog onDownload={agentDetail ? downloadDiagram : undefined} architectureName={agentDetail?.name || "database-schema"} />

        {/* 4. CASCADE Drop Simulator (Pro & AI tier) */}
        <CascadeSimulatorDialog agentDetail={agentDetail} />

        {/* 5. Mermaid Import & Export Dialogs (Pro & AI tier) */}
        <MermaidImportDialog agentDetail={agentDetail} onVersionChange={onVersionChange} />
        <MermaidExportDialog agentDetail={agentDetail} />
      </div>
    </div>
  );
}
