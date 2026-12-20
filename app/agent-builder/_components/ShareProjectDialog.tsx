"use client";

import React, { useState, useContext } from "react";
import { useReactFlow } from "@xyflow/react";
import { Agent } from "@/types/AgentTypes";
import { UserDetailContext } from "@/context/UserDetailContext";
import { useAuth } from "@clerk/nextjs";
import { getUserPlanCode, canAccessFeature, notifyFeatureLocked } from "@/lib/planAccess";
import PlanUpgradeModal from "@/components/plans/PlanUpgradeModal";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import {
  Share2,
  Copy,
  Check,
  ExternalLink,
  Eye,
  Users,
  Clock,
  BarChart3,
  Globe2,
  Download,
} from "lucide-react";
import { toast } from "sonner";
import { useMutation, useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import Link from "next/link";

interface ShareProjectDialogProps {
  agentDetail?: Agent;
  published?: boolean;
  onSharingChange: (published: boolean) => void;
  onDownload: () => void;
}

function formatDuration(totalSeconds: number): string {
  if (!totalSeconds || totalSeconds < 60) {
    return `${totalSeconds || 0}s`;
  }
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  if (mins < 60) {
    return `${mins}m ${secs}s`;
  }
  const hours = Math.floor(mins / 60);
  const remMins = mins % 60;
  return `${hours}h ${remMins}m`;
}

export default function ShareProjectDialog({ agentDetail, published, onSharingChange, onDownload }: ShareProjectDialogProps) {
  const { getViewport } = useReactFlow();
  const publish = useMutation(api.agent.PublishAgent);
  const [changing, setChanging] = useState(false);
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const [showUpgradeModal, setShowUpgradeModal] = useState(false);

  const { userDetails } = useContext(UserDetailContext);
  const { has } = useAuth();
  const userPlan = getUserPlanCode(userDetails, has);
  const isAllowed = canAccessFeature("share_project", userPlan);

  // Owners can still revoke an existing link after a plan downgrade.
  const handleOpenChange = (nextOpen: boolean) => {
    if (nextOpen && !isAllowed && !published) {
      notifyFeatureLocked("share_project", userPlan);
      setShowUpgradeModal(true);
      return;
    }
    setOpen(nextOpen);
  };

  const agentId = agentDetail?.agentId || "";
  const id = encodeURIComponent(agentId);
  const previewUrl = published && typeof window !== "undefined" ? `${window.location.origin}/preview/${id}` : "";

  async function toggleSharing() {
    if (!agentDetail || published === undefined || changing) return;
    if (!published && !isAllowed) {
      notifyFeatureLocked("share_project", userPlan);
      return;
    }
    setChanging(true);
    try {
      await publish({ id: agentDetail._id, published: !published, viewport: getViewport() });
      onSharingChange(!published);
      toast.success(published ? "Public links disabled" : "Public links enabled");
    } catch {
      toast.error("Could not update sharing");
    } finally {
      setChanging(false);
    }
  }

  // Live analytics for this specific architecture
  const stats = useQuery(
    api.analytics.GetAgentAnalytics,
    agentId ? { agentId } : "skip"
  );

  const handleCopy = async (noteVault = false) => {
    if (!previewUrl) return;
    try {
      await navigator.clipboard.writeText(noteVault ? `${window.location.origin}/api/share/${id}` : previewUrl);
      setCopied(!noteVault);
      toast.success(noteVault ? "NoteVault share URL copied" : "Preview link copied");
      setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error("Failed to copy link");
    }
  };

  return (
    <>
      <Dialog open={open} onOpenChange={handleOpenChange}>
        <DialogTrigger asChild>
          <Button
            variant="outline"
            size="sm"
            className="h-8 px-2.5 sm:px-3 text-xs font-medium border-border/80 hover:bg-muted/70 text-foreground flex items-center gap-1.5 transition-all shadow-2xs"
            title="Share Architecture Preview"
          >
            <Share2 className="h-3.5 w-3.5 text-[#ffee72]" />
            <span className="hidden sm:inline">Share</span>
            {!isAllowed && !published && (
              <Badge className="bg-amber-400 text-black text-[9px] px-1 py-0 font-bold font-mono">
                PRO
              </Badge>
            )}
          </Button>
        </DialogTrigger>

      <DialogContent className="sm:max-w-md max-h-[90dvh] overflow-y-auto bg-card border-border/80 shadow-2xl">
        <DialogHeader className="space-y-1.5">
          <div className="flex items-center gap-2">
            <div className="size-8 rounded-lg bg-[#ffc507]/15 border border-[#ffdf27]/30 flex items-center justify-center text-[#ffee72]">
              <Share2 className="size-4" />
            </div>
            <div>
              <DialogTitle className="text-base font-bold text-foreground">
                Share Architecture Preview
              </DialogTitle>
              <DialogDescription className="text-xs text-muted-foreground">
                Generate a live, read-only preview link for teammates or clients.
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>

        <div className="space-y-4 pt-2">
          {/* Permission Notice */}
          <div className="flex items-center justify-between p-2.5 rounded-lg bg-muted/40 border border-border/60">
            <div className="flex items-center gap-2 min-w-0">
              <Globe2 className="size-4 text-emerald-400 shrink-0" />
              <div className="text-xs leading-tight">
                <span className="font-semibold text-foreground">{published ? "Public · View only" : "Private"}</span>
                <p className="text-[11px] text-muted-foreground">
                  {published ? "Anyone with the link can view and download the saved diagram." : "Enabling sharing makes the saved diagram public to anyone with the link."}
                </p>
              </div>
            </div>
            <Button size="sm" variant="outline" disabled={changing || published === undefined} onClick={toggleSharing}>
              {published ? "Disable sharing" : "Enable sharing"}
            </Button>
          </div>

          {/* Share Link Input */}
          <div className="space-y-1.5">
            <label className="text-xs font-medium text-foreground flex items-center justify-between">
              <span>Preview Link</span>
            </label>
            <div className="flex items-center gap-2">
              <Input
                readOnly
                value={previewUrl} placeholder="Enable sharing to get a link"
                className="h-9 font-mono text-xs bg-muted/30 border-border/80 focus-visible:ring-[#ffc507]/40 select-all"
                onClick={(e) => (e.target as HTMLInputElement).select()}
              />
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={!published} onClick={() => handleCopy()}
                className="h-9 px-3 shrink-0 border-border/80 hover:bg-muted text-foreground transition-all"
                title="Copy share link"
              >
                {copied ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-emerald-400 mr-1" />
                    <span className="text-xs text-emerald-400 font-medium">Copied</span>
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5 mr-1" />
                    <span className="text-xs">Copy</span>
                  </>
                )}
              </Button>
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="outline" className="text-xs" disabled={!published} onClick={() => handleCopy(true)}>
              <Copy className="size-3.5" /> Copy NoteVault Share URL
            </Button>
            <Button size="sm" variant="outline" className="text-xs" disabled={!agentDetail} onClick={onDownload}>
              <Download className="size-3.5" /> Download .archflow
            </Button>
          </div>

          {/* Quick Stats Banner */}
          <div className="grid grid-cols-3 gap-2 p-2.5 rounded-lg bg-zinc-950/60 border border-border/50 text-center">
            <div className="space-y-0.5">
              <div className="flex items-center justify-center gap-1 text-[11px] text-muted-foreground">
                <Eye className="size-3 text-sky-400" />
                <span>Views</span>
              </div>
              <p className="text-sm font-bold font-mono text-foreground">
                {stats?.totalViews ?? 0}
              </p>
            </div>
            <div className="space-y-0.5 border-x border-border/40">
              <div className="flex items-center justify-center gap-1 text-[11px] text-muted-foreground">
                <Users className="size-3 text-[#ffee72]" />
                <span>Visitors</span>
              </div>
              <p className="text-sm font-bold font-mono text-foreground">
                {stats?.uniqueVisitors ?? 0}
              </p>
            </div>
            <div className="space-y-0.5">
              <div className="flex items-center justify-center gap-1 text-[11px] text-muted-foreground">
                <Clock className="size-3 text-emerald-400" />
                <span>Total Time</span>
              </div>
              <p className="text-sm font-bold font-mono text-foreground">
                {formatDuration(stats?.totalDurationSeconds ?? 0)}
              </p>
            </div>
          </div>

          {/* Actions & Deep Link to Analytics */}
          <div className="flex items-center justify-between pt-1">
            <Link
              href={`/dashboard/analytics?agentId=${agentId}`}
              className="text-xs font-medium text-[#ffee72] hover:underline flex items-center gap-1 transition-colors"
            >
              <BarChart3 className="size-3.5" />
              <span>Full Analytics Dashboard →</span>
            </Link>

            <Button
              type="button"
              size="sm"
              variant="secondary"
              disabled={!published} onClick={() => window.open(previewUrl, "_blank", "noopener,noreferrer")}
              className="h-8 text-xs font-medium flex items-center gap-1.5"
            >
              <ExternalLink className="size-3.5" />
              <span>Open Preview</span>
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>

    <PlanUpgradeModal
      open={showUpgradeModal}
      onOpenChange={setShowUpgradeModal}
      featureKey="share_project"
      currentPlan={userPlan}
    />
  </>
);
}
