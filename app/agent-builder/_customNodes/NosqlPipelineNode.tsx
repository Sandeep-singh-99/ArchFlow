"use client";

import React, { memo } from "react";
import { Handle, Position } from "@xyflow/react";
import { GitMerge } from "lucide-react";
import { Badge } from "@/components/ui/badge";

export interface NosqlPipelineNodeData {
  label?: string;
  name?: string;
  collectionName?: string;
  stages?: string[] | string;
}

function NosqlPipelineNode({ data, selected }: { data: NosqlPipelineNodeData; selected?: boolean }) {
  const pipelineName = data.name || data.label || "orders_summary";
  const collectionName = data.collectionName || "orders";
  const stages = Array.isArray(data.stages)
    ? data.stages.map((s) => String(s).trim()).filter(Boolean)
    : typeof data.stages === "string"
      ? data.stages.split(",").map((s) => s.trim()).filter(Boolean)
      : ["$match", "$lookup", "$group"];

  return (
    <div
      className={`min-w-[230px] max-w-[300px] rounded-xl border bg-card/95 backdrop-blur-md shadow-lg transition-all ${
        selected ? "border-orange-500 ring-2 ring-orange-500/30 shadow-orange-500/20" : "border-border/80 hover:border-orange-500/50"
      }`}
    >
      <Handle type="target" position={Position.Top} id="top" className="!w-2.5 !h-2.5 !bg-orange-500 border-2 border-background" />
      <Handle type="source" position={Position.Bottom} id="bottom" className="!w-2.5 !h-2.5 !bg-orange-500 border-2 border-background" />
      <Handle type="target" position={Position.Left} id="left" className="!w-2.5 !h-2.5 !bg-orange-500 border-2 border-background" />
      <Handle type="source" position={Position.Right} id="right" className="!w-2.5 !h-2.5 !bg-orange-500 border-2 border-background" />

      <div className="px-3.5 py-2.5 border-b border-border/80 bg-orange-500/10 rounded-t-xl flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <div className="p-1 rounded-md bg-orange-500/20 text-orange-600 dark:text-orange-400 shrink-0">
            <GitMerge className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <div className="text-[10px] uppercase font-mono tracking-wider text-muted-foreground truncate">
              PIPELINE ON {collectionName}
            </div>
            <div className="text-xs font-bold text-foreground truncate font-mono">
              {pipelineName}
            </div>
          </div>
        </div>
        <Badge variant="outline" className="text-[10px] px-1.5 py-0 h-4 border-orange-500/30 text-orange-600 dark:text-orange-400 bg-orange-500/15">
          AGG
        </Badge>
      </div>

      <div className="p-3 space-y-1.5 font-mono">
        <div className="text-[10px] text-muted-foreground">Stages:</div>
        <div className="flex flex-col gap-1">
          {stages.map((stage, idx) => (
            <div
              key={idx}
              className="text-[10px] px-2 py-1 rounded bg-muted/50 text-foreground border border-border/50 flex items-center gap-1.5"
            >
              <span className="text-orange-500 font-bold">{idx + 1}.</span>
              <span className="truncate">{stage}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export default memo(NosqlPipelineNode);
