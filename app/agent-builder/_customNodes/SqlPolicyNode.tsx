"use client";

import React, { memo } from "react";
import { Handle, Position } from "@xyflow/react";
import { ShieldAlert } from "lucide-react";
import { Badge } from "@/components/ui/badge";

export interface SqlPolicyNodeData {
  label?: string;
  name?: string;
  tableName?: string;
  command?: "ALL" | "SELECT" | "INSERT" | "UPDATE" | "DELETE";
  role?: string;
  usingExpr?: string;
  checkExpr?: string;
}

function SqlPolicyNode({ data, selected }: { data: SqlPolicyNodeData; selected?: boolean }) {
  const policyName = data.name || data.label || "users_own_rows";
  const tableName = data.tableName || "users";
  const command = data.command || "SELECT";
  const role = data.role || "authenticated";
  const usingExpr = data.usingExpr || "auth.uid() = user_id";

  return (
    <div
      className={`min-w-[230px] max-w-[300px] rounded-xl border bg-card/95 backdrop-blur-md shadow-lg transition-all ${
        selected ? "border-emerald-500 ring-2 ring-emerald-500/30 shadow-emerald-500/20" : "border-border/80 hover:border-emerald-500/50"
      }`}
    >
      <Handle type="target" position={Position.Top} id="top" className="!w-2.5 !h-2.5 !bg-emerald-500 border-2 border-background" />
      <Handle type="source" position={Position.Bottom} id="bottom" className="!w-2.5 !h-2.5 !bg-emerald-500 border-2 border-background" />
      <Handle type="target" position={Position.Left} id="left" className="!w-2.5 !h-2.5 !bg-emerald-500 border-2 border-background" />
      <Handle type="source" position={Position.Right} id="right" className="!w-2.5 !h-2.5 !bg-emerald-500 border-2 border-background" />

      <div className="px-3.5 py-2.5 border-b border-border/80 bg-emerald-500/5 rounded-t-xl flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <div className="p-1 rounded-md bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 shrink-0">
            <ShieldAlert className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <div className="text-[10px] uppercase font-mono tracking-wider text-muted-foreground truncate">
              RLS ON {tableName}
            </div>
            <div className="text-xs font-bold text-foreground truncate font-mono">
              {policyName}
            </div>
          </div>
        </div>
        <Badge variant="outline" className="text-[10px] px-1.5 py-0 h-4 border-emerald-500/30 text-emerald-600 dark:text-emerald-400 bg-emerald-500/10">
          {command}
        </Badge>
      </div>

      <div className="p-3 space-y-2 text-[10px] font-mono">
        <div className="flex items-center justify-between text-muted-foreground">
          <span>Role:</span>
          <span className="font-semibold text-foreground">{role}</span>
        </div>
        <div>
          <div className="text-muted-foreground mb-1">USING:</div>
          <div className="px-2 py-1 rounded bg-muted/50 text-foreground border border-border/50 break-words">
            {usingExpr}
          </div>
        </div>
        {data.checkExpr && (
          <div>
            <div className="text-muted-foreground mb-1">WITH CHECK:</div>
            <div className="px-2 py-1 rounded bg-muted/50 text-foreground border border-border/50 break-words">
              {data.checkExpr}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

export default memo(SqlPolicyNode);
