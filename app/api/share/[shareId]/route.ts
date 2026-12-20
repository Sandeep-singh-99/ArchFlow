import { fetchQuery } from "convex/nextjs";
import { api } from "@/convex/_generated/api";
import { archFlowDocument } from "@/lib/archFlowDocument";

export async function GET(request: Request, context: { params: Promise<{ shareId: string }> }) {
  const { shareId } = await context.params;
  const project = await fetchQuery(api.agent.GetSharedProject, { agentId: shareId });
  const headers = { "Cache-Control": "no-store", Vary: "Accept" };
  if (!project) {
    return Response.json({ error: "Diagram not found" }, { status: 404, headers });
  }
  return Response.json(archFlowDocument(project, new URL(request.url).origin), { headers });
}
