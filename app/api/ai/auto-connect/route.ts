import { auth, currentUser } from "@clerk/nextjs/server";
import type { Edge, Node } from "@xyflow/react";
import { ConvexHttpClient } from "convex/browser";
import { z } from "zod";
import { api } from "@/convex/_generated/api";
import { buildSchemaAutoConnectGraph, type ThinkingStep } from "@/lib/ai/schemaGraph";
import { checkRateLimitAsync, readJsonWithLimit, withTimeout } from "@/lib/rateLimit";

const MAX_REQUEST_BYTES = 512 * 1024;

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const AUTO_CONNECT_TOKEN_COST = 100;

const CanvasNodeInputSchema = z.object({
  id: z.string().min(1),
  type: z.string().optional(),
  position: z
    .object({
      x: z.number(),
      y: z.number(),
    })
    .optional(),
  data: z.record(z.string(), z.unknown()).default({}),
}).passthrough();

const CanvasEdgeInputSchema = z.object({
  id: z.string().min(1),
  source: z.string().min(1),
  target: z.string().min(1),
}).passthrough();

const RequestSchema = z.object({
  nodes: z.array(CanvasNodeInputSchema).min(1, "Add at least one table or collection first."),
  edges: z.array(CanvasEdgeInputSchema).default([]),
});

function formatSse(event: string, data: unknown): Uint8Array {
  const payload = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
  return new TextEncoder().encode(payload);
}

export async function POST(req: Request) {
  try {
    const { userId } = await auth();
    const user = await currentUser();
    if (!userId || !user) {
      return new Response(JSON.stringify({ error: "Unauthorized" }), {
        status: 401,
        headers: { "Content-Type": "application/json" },
      });
    }

    const rate = await checkRateLimitAsync(`ai-auto-connect:${userId}`, 10, 60_000);
    if (!rate.allowed) {
      return new Response(
        JSON.stringify({ error: "Too many AI requests. Please wait before trying again." }),
        {
          status: 429,
          headers: {
            "Content-Type": "application/json",
            "Retry-After": String(rate.retryAfterSeconds),
          },
        }
      );
    }

    const userEmail = user.primaryEmailAddress?.emailAddress;
    const convexUrl = process.env.NEXT_PUBLIC_CONVEX_URL;
    const serverSecret =
      process.env.CONVEX_SERVER_SECRET ||
      process.env.RAZORPAY_KEY_SECRET ||
      "";

    if (!userEmail || !convexUrl || !serverSecret) {
      return new Response(
        JSON.stringify({ error: "AI billing verification is unavailable on server." }),
        { status: 503, headers: { "Content-Type": "application/json" } }
      );
    }

    const bodyResult = await readJsonWithLimit(req, MAX_REQUEST_BYTES);
    if (!bodyResult.ok) {
      return new Response(JSON.stringify({ error: bodyResult.error }), {
        status: bodyResult.status,
        headers: { "Content-Type": "application/json" },
      });
    }
    const parsed = RequestSchema.safeParse(bodyResult.data);
    if (!parsed.success) {
      return new Response(
        JSON.stringify({ error: parsed.error.issues[0]?.message || "Invalid request payload." }),
        { status: 400, headers: { "Content-Type": "application/json" } }
      );
    }

    const convex = new ConvexHttpClient(convexUrl);
    const quotaResult = await withTimeout(
      convex.mutation(api.user.ConsumeAiTokens, {
        email: userEmail,
        cost: AUTO_CONNECT_TOKEN_COST,
        serverSecret,
        requireAiPlan: true,
      }),
      8_000,
      "Quota verification timed out."
    );

    if (!quotaResult.allowed) {
      return new Response(JSON.stringify({ error: quotaResult.reason }), {
        status: quotaResult.status,
        headers: { "Content-Type": "application/json" },
      });
    }

    const inputNodes = parsed.data.nodes as unknown as Node[];
    const inputEdges = parsed.data.edges as unknown as Edge[];

    const graph = buildSchemaAutoConnectGraph();

    const stream = new ReadableStream<Uint8Array>({
      async start(controller) {
        try {
          controller.enqueue(
            formatSse("thinking", {
              agent: "Orchestrator",
              title: "Initializing LangGraph multi-agent pipeline...",
              thought: `Dispatching ${inputNodes.length} node(s) and ${inputEdges.length} existing edge(s) to Gemini agents.`,
              timestamp: Date.now(),
            } satisfies ThinkingStep)
          );

          let finalUpdatedNodes: Node[] = inputNodes;
          let finalAddedNodes: Node[] = [];
          let finalAddedEdges: Edge[] = [];
          const allThinking: ThinkingStep[] = [];

          const graphStream = await graph.stream(
            {
              nodes: inputNodes,
              edges: inputEdges,
            },
            { streamMode: "updates" }
          );

          for await (const update of graphStream) {
            for (const nodeOutput of Object.values(update)) {
              if (!nodeOutput || typeof nodeOutput !== "object") continue;
              const chunk = nodeOutput as Record<string, unknown>;

              if (Array.isArray(chunk.thinkingSteps)) {
                for (const step of chunk.thinkingSteps as ThinkingStep[]) {
                  allThinking.push(step);
                  controller.enqueue(formatSse("thinking", step));
                }
              }

              if (Array.isArray(chunk.finalUpdatedNodes)) {
                finalUpdatedNodes = chunk.finalUpdatedNodes as Node[];
              }
              if (Array.isArray(chunk.finalAddedNodes)) {
                finalAddedNodes = chunk.finalAddedNodes as Node[];
              }
              if (Array.isArray(chunk.finalAddedEdges)) {
                finalAddedEdges = chunk.finalAddedEdges as Edge[];
              }
            }
          }

          controller.enqueue(
            formatSse("result", {
              updatedNodes: finalUpdatedNodes,
              addedNodes: finalAddedNodes,
              addedEdges: finalAddedEdges,
              thinkingSteps: allThinking,
            })
          );
          controller.close();
        } catch (err) {
          const message =
            err instanceof Error ? err.message : "AI auto-connect pipeline failed.";
          controller.enqueue(formatSse("error", { error: message }));
          controller.close();
        }
      },
    });

    return new Response(stream, {
      headers: {
        "Content-Type": "text/event-stream; charset=utf-8",
        "Cache-Control": "no-cache, no-transform",
        Connection: "keep-alive",
      },
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Internal server error";
    return new Response(JSON.stringify({ error: message }), {
      status: 500,
      headers: { "Content-Type": "application/json" },
    });
  }
}
