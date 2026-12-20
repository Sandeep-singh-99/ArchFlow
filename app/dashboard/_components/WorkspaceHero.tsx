import Link from "next/link";
import { BarChart3, Boxes, Database, Plus, Workflow } from "lucide-react";
import { Button } from "@/components/ui/button";

export default function WorkspaceHero({ onCreate }: { onCreate?: () => void }) {
  return (
    <header className="relative isolate overflow-hidden rounded-2xl border border-white/10 bg-[#101017] px-5 py-7 sm:px-8 sm:py-9">
      {/* Background radial accent glow */}
      <div aria-hidden className="pointer-events-none absolute inset-0 -z-10 bg-[radial-gradient(ellipse_at_right_top,#373051,transparent_70%)]" />
      <div aria-hidden className="pointer-events-none absolute inset-y-0 right-0 -z-10 hidden w-2/5 bg-[radial-gradient(#c8b9f24a_1px,transparent_1px)] bg-size-[16px_16px] mask-[linear-gradient(90deg,transparent,black_35%)] md:block">
        <div className="absolute top-1/2 right-5 flex -translate-y-1/2 items-center lg:right-8">
          <div className="grid size-15 place-items-center rounded-2xl border border-violet-300/30 bg-[#1c192b] text-violet-200 shadow-lg shadow-black/25 lg:size-18">
            <Database className="size-6" />
          </div>
          <div className="w-7 border-t border-dashed border-violet-300/55 lg:w-10" />
          <div className="flex h-28 flex-col justify-between border-l border-violet-300/35">
            <div className="grid size-10 -translate-y-1/2 place-items-center rounded-xl border border-violet-300/25 bg-[#1c192b] text-violet-200"><Workflow className="size-4" /></div>
            <div className="grid size-10 translate-y-1/2 place-items-center rounded-xl border border-emerald-300/25 bg-[#172526] text-emerald-200"><Boxes className="size-4" /></div>
          </div>
        </div>
      </div>

      {/* Workspace heading and entry points */}
      <div className="relative max-w-lg md:w-2/3">
        <h1 className="text-3xl font-semibold tracking-tight text-foreground sm:text-4xl lg:text-5xl">Database workspace</h1>
        <p className="mt-3 max-w-sm text-sm leading-relaxed text-muted-foreground">
          Design SQL and NoSQL schemas, map relationships, and open your projects in the visual canvas.
        </p>

        {/* Primary schema creation action */}
        <div className="mt-6 flex flex-wrap items-center gap-2.5">
          <Button onClick={onCreate} disabled={!onCreate} className="h-10 cursor-pointer bg-[#ffe47a] px-4 font-semibold text-zinc-950 hover:bg-[#ffed9d]">
            <Plus aria-hidden />
            New schema
          </Button>
          <Button asChild variant="outline" className="h-10 border-white/15 bg-white/5 px-4 hover:bg-white/10">
            <Link href="/dashboard/analytics"><BarChart3 aria-hidden /> Share analytics</Link>
          </Button>
        </div>
      </div>
    </header>
  );
}
