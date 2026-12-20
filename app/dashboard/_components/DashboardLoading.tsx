"use client";

import { usePathname } from "next/navigation";
import { CreditCard } from "lucide-react";
import { Sidebar, SidebarProvider } from "@/components/ui/sidebar";
import { Skeleton } from "@/components/ui/skeleton";
import DashboardMetricsBar from "./DashboardMetricsBar";
import WorkspaceHero from "./WorkspaceHero";

function Placeholder({ className }: { className: string }) {
  return <Skeleton className={`bg-white/[0.09] motion-reduce:animate-none ${className}`} />;
}

function ProjectCardSkeleton() {
  return (
    <div className="overflow-hidden rounded-2xl border border-border bg-card">
      <div className="flex items-center gap-2 border-b border-border bg-[#1c1826] bg-[radial-gradient(#ffffff20_1px,transparent_1px)] bg-size-[14px_14px] p-4">
        <Placeholder className="size-10 rounded-xl" />
        <Placeholder className="h-5 w-12" />
        <Placeholder className="h-5 w-16" />
        <Placeholder className="ml-auto size-7" />
      </div>
      <div className="space-y-4 px-4 py-4">
        <Placeholder className="h-5 w-3/5" />
        <div className="flex gap-2">
          <Placeholder className="h-5 w-20" />
          <Placeholder className="h-5 w-24" />
        </div>
      </div>
      <div className="flex justify-end border-t border-border bg-muted/25 px-4 py-2">
        <Placeholder className="h-8 w-28" />
      </div>
    </div>
  );
}

export function WorkspaceSkeleton() {
  return (
    <main aria-busy="true" className="mx-auto w-full max-w-[90rem] space-y-6 px-4 pt-4 pb-12 sm:px-6 sm:pt-6 lg:px-8 lg:pt-8">
      <span role="status" className="sr-only">Loading your architectures</span>
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_17rem]">
        <WorkspaceHero />
        <div aria-hidden className="flex flex-col rounded-2xl border border-border bg-card p-5">
          <div className="flex items-center gap-3">
            <span className="grid size-9 place-items-center rounded-xl bg-violet-300/10 text-violet-200">
              <CreditCard className="size-4" />
            </span>
            <div className="space-y-1">
              <p className="text-xs font-medium text-muted-foreground">Workspace plan</p>
              <Placeholder className="h-4 w-20" />
            </div>
          </div>
          <div className="my-5 space-y-2">
            <Placeholder className="h-5 w-3/4" />
            <Placeholder className="h-1.5 w-full rounded-full" />
          </div>
          <Placeholder className="mt-auto h-9 w-36" />
        </div>
      </div>
      {/* Shimmering Metrics Bar Skeleton */}
      <DashboardMetricsBar />
      <section aria-hidden className="space-y-4">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-xl font-semibold tracking-tight sm:text-2xl">Your architectures</h2>
          <Placeholder className="h-4 w-20" />
        </div>
        <div className="rounded-2xl border border-border bg-card p-3">
          <div className="flex flex-wrap gap-2">
            <Placeholder className="h-10 w-full sm:min-w-40 sm:flex-1" />
            <Placeholder className="h-10 w-24" />
            <Placeholder className="h-10 w-28" />
            <Placeholder className="ml-auto h-10 w-18" />
          </div>
          <div className="mt-3 flex gap-1.5 border-t border-border pt-3">
            <Placeholder className="h-8 w-14" />
            <Placeholder className="h-8 w-20" />
            <Placeholder className="h-8 w-24" />
          </div>
        </div>
        {/* Shimmering Cards Skeleton */}
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {[1, 2, 3].map(item => <ProjectCardSkeleton key={item} />)}
        </div>
      </section>
    </main>
  );
}

export default function DashboardLoading() {
  const path = usePathname();
  return (
    <SidebarProvider>
      <Sidebar collapsible="icon">
        <div aria-hidden className="flex h-full flex-col bg-[#0e0e14]">
          <div className="flex items-center gap-3 border-b border-sidebar-border px-5 py-4.5">
            <Placeholder className="size-9 rounded-lg" />
            <div className="space-y-2">
              <Placeholder className="h-3.5 w-20" />
              <Placeholder className="h-3 w-24" />
            </div>
          </div>
          <div className="space-y-1.5 px-3 py-3">
            <Placeholder className="mx-3 my-2 h-4 w-20" />
            {["w-32", "w-28", "w-24", "w-20"].map(width => (
              <div key={width} className="flex h-10 items-center gap-3 px-3">
                <Placeholder className="size-4" />
                <Placeholder className={`h-3.5 ${width}`} />
              </div>
            ))}
          </div>
          <div className="mt-auto border-t border-sidebar-border p-3">
            <SidebarPlanSkeleton />
          </div>
        </div>
      </Sidebar>
      <div className="min-w-0 flex-1">
        <div aria-hidden className="flex h-14 items-center gap-3 border-b border-border/80 px-4 md:px-6">
          <Placeholder className="size-6" />
          <Placeholder className="h-4 w-40 sm:w-64" />
          <Placeholder className="ml-auto size-8 rounded-lg" />
        </div>
        {path === "/dashboard" ? <WorkspaceSkeleton /> : (
          <div role="status" className="space-y-5 p-4 sm:p-6 lg:p-8">
            <span className="sr-only">Loading dashboard</span>
            <Placeholder className="h-44 rounded-2xl" />
            <Placeholder className="h-80 rounded-2xl" />
          </div>
        )}
      </div>
    </SidebarProvider>
  );
}

export function SidebarPlanSkeleton() {
  return (
    <div aria-hidden className="space-y-3 rounded-xl border border-white/10 bg-[radial-gradient(ellipse_at_top_left,#242034,#15141d_75%)] p-3 group-data-[collapsible=icon]:hidden">
      <div className="flex items-center gap-2.5">
        <Placeholder className="size-8" />
        <Placeholder className="h-4 w-24" />
      </div>
      <Placeholder className="h-4 w-4/5" />
      <Placeholder className="h-1.5 rounded-full" />
      <Placeholder className="h-8" />
    </div>
  );
}
