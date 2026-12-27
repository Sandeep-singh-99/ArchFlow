"use client";

import React, { useContext, useMemo, useState } from "react";
import Link from "next/link";
import { useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import { UserDetailContext } from "@/context/UserDetailContext";
import {
  Boxes,
  Database,
  Eye,
  FolderKanban,
  Lock,
  Search,
} from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";

const dateFormat = new Intl.DateTimeFormat("en-IN", { dateStyle: "medium" });

export default function AdminProjectsPage() {
  const { userDetails } = useContext(UserDetailContext);
  const projects = useQuery(
    api.admin.GetAllProjects,
    userDetails?._id ? { adminUserId: userDetails._id } : "skip"
  );

  const [searchQuery, setSearchQuery] = useState("");
  const [typeFilter, setTypeFilter] = useState<"all" | "sql" | "nosql">("all");

  const filtered = useMemo(() => {
    if (!projects) return [];
    const q = searchQuery.trim().toLowerCase();
    return projects.filter((p) => {
      const matchesSearch =
        !q ||
        p.name.toLowerCase().includes(q) ||
        p.owner.name.toLowerCase().includes(q) ||
        p.owner.email.toLowerCase().includes(q);
      const isNosql = p.schemaType === "nosql";
      const matchesType =
        typeFilter === "all" || (typeFilter === "nosql" ? isNosql : !isNosql);
      return matchesSearch && matchesType;
    });
  }, [projects, searchQuery, typeFilter]);

  return (
    <div className="space-y-6 max-w-7xl mx-auto">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold tracking-tight flex items-center gap-2">
            <FolderKanban className="h-5 w-5 text-primary" />
            <span>User Projects</span>
            <Badge
              variant="outline"
              className="text-[10px] font-mono gap-1 text-muted-foreground"
            >
              <Lock className="h-3 w-3" />
              Read-only
            </Badge>
          </h1>
          <p className="text-xs text-muted-foreground">
            Inspect database schemas created by users across the platform without editing them.
          </p>
        </div>

        <Badge variant="outline" className="font-mono text-xs py-1 px-3 w-fit">
          {filtered.length} of {projects?.length ?? 0} projects
        </Badge>
      </div>

      {/* Filter Toolbar */}
      <Card className="border-border bg-card/60">
        <CardContent className="p-4">
          <div className="flex flex-col sm:flex-row gap-3 items-center justify-between">
            <div className="relative w-full sm:w-80">
              <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
              <Input
                placeholder="Search project or owner..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="pl-9 h-9 text-xs"
              />
            </div>

            <div className="flex items-center rounded-lg border border-border p-0.5 bg-muted/40 text-xs w-full sm:w-auto">
              {(
                [
                  { key: "all", label: "All Types", active: "text-foreground" },
                  { key: "sql", label: "SQL", active: "text-amber-400" },
                  { key: "nosql", label: "NoSQL", active: "text-emerald-400" },
                ] as const
              ).map(({ key, label, active }) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setTypeFilter(key)}
                  className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                    typeFilter === key
                      ? `bg-card shadow-xs font-semibold ${active}`
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Projects Table */}
      <Card className="border-border bg-card/60 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="bg-muted/50 border-b border-border text-muted-foreground font-medium uppercase text-[10px] tracking-wider font-mono">
              <tr>
                <th className="py-3 px-4">Project</th>
                <th className="py-3 px-4">Owner</th>
                <th className="py-3 px-4">Type</th>
                <th className="py-3 px-4">Nodes / Edges</th>
                <th className="py-3 px-4">Visibility</th>
                <th className="py-3 px-4">Updated</th>
                <th className="py-3 px-4 text-right">View</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {!projects ? (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-muted-foreground">
                    Loading user projects...
                  </td>
                </tr>
              ) : filtered.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-muted-foreground">
                    No projects match your filters.
                  </td>
                </tr>
              ) : (
                filtered.map((p) => {
                  const isNosql = p.schemaType === "nosql";
                  return (
                    <tr key={String(p._id)} className="hover:bg-muted/30 transition-colors">
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-2.5">
                          <div className="h-8 w-8 rounded-lg bg-muted flex items-center justify-center shrink-0">
                            {isNosql ? (
                              <Boxes className="h-4 w-4 text-emerald-400" />
                            ) : (
                              <Database className="h-4 w-4 text-amber-400" />
                            )}
                          </div>
                          <span className="font-semibold text-foreground">{p.name}</span>
                        </div>
                      </td>

                      <td className="py-3 px-4">
                        <div className="flex items-center gap-2.5">
                          {p.owner.imageUrl ? (
                            <img
                              src={p.owner.imageUrl}
                              alt={p.owner.name}
                              className="h-7 w-7 rounded-full border border-border object-cover shrink-0"
                            />
                          ) : (
                            <div className="h-7 w-7 rounded-full bg-primary/10 text-primary flex items-center justify-center font-bold text-[11px] shrink-0">
                              {p.owner.name.charAt(0) || "U"}
                            </div>
                          )}
                          <div className="flex flex-col min-w-0">
                            <span className="font-medium text-foreground truncate">
                              {p.owner.name}
                            </span>
                            <span className="text-[11px] text-muted-foreground truncate">
                              {p.owner.email}
                            </span>
                          </div>
                        </div>
                      </td>

                      <td className="py-3 px-4">
                        <Badge
                          variant="outline"
                          className={`text-[10px] font-mono ${
                            isNosql
                              ? "border-emerald-500/30 text-emerald-400 bg-emerald-500/10"
                              : "border-amber-500/30 text-amber-400 bg-amber-500/10"
                          }`}
                        >
                          {isNosql ? "NoSQL" : "SQL"}
                        </Badge>
                      </td>

                      <td className="py-3 px-4 font-mono text-muted-foreground">
                        <span className="text-foreground font-semibold">{p.nodeCount}</span>{" "}
                        {isNosql ? "coll" : "tbl"} ·{" "}
                        <span className="text-foreground font-semibold">{p.edgeCount}</span> rel
                      </td>

                      <td className="py-3 px-4">
                        <Badge
                          variant="outline"
                          className={`text-[10px] font-mono ${
                            p.published
                              ? "border-sky-500/30 text-sky-400 bg-sky-500/10"
                              : "border-border text-muted-foreground"
                          }`}
                        >
                          {p.published ? "Published" : "Private"}
                        </Badge>
                      </td>

                      <td className="py-3 px-4 text-muted-foreground whitespace-nowrap">
                        {dateFormat.format(p.updatedAt)}
                      </td>

                      <td className="py-3 px-4 text-right">
                        <Button
                          asChild
                          variant="outline"
                          size="sm"
                          className="h-7 px-2.5 text-xs gap-1.5"
                        >
                          <Link href={`/admin/projects/${encodeURIComponent(p.agentId)}`}>
                            <Eye className="h-3.5 w-3.5" />
                            <span>View</span>
                          </Link>
                        </Button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}
