import { Doc, Id } from "./_generated/dataModel";
import { MutationCtx, QueryCtx } from "./_generated/server";

type AuthCtx = {
  auth: {
    getUserIdentity: () => Promise<{
      email?: string | null;
      emailVerified?: boolean | null;
      subject?: string | null;
    } | null>;
  };
  db: MutationCtx["db"] | QueryCtx["db"];
};

/**
 * Verifies that the caller has a valid, email-verified Clerk/Convex JWT identity.
 */
export async function requireVerifiedIdentity(ctx: AuthCtx) {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity || !identity.email || identity.emailVerified !== true) {
    throw new Error("Forbidden: Verified user identity required.");
  }
  return {
    ...identity,
    email: identity.email,
  };
}

/**
 * Verifies that the authenticated caller owns the given UserTable record.
 */
export async function requireAuthenticatedUser(
  ctx: AuthCtx,
  userId: Id<"UserTable">
): Promise<{ user: Doc<"UserTable">; email: string }> {
  const identity = await requireVerifiedIdentity(ctx);
  const user = await ctx.db.get(userId);
  if (!user || user.email.toLowerCase() !== identity.email.toLowerCase()) {
    throw new Error("Forbidden: Account ownership verification failed.");
  }
  return { user, email: identity.email };
}

/**
 * Verifies that the authenticated caller owns the given AgentTable project.
 */
export async function requireProjectOwner(
  ctx: AuthCtx,
  projectId: Id<"AgentTable">
): Promise<{
  project: Doc<"AgentTable">;
  owner: Doc<"UserTable">;
  email: string;
}> {
  const project = await ctx.db.get(projectId);
  if (!project) {
    throw new Error("Database schema not found.");
  }

  const identity = await requireVerifiedIdentity(ctx);
  const owner = await ctx.db.get(project.userId);
  if (!owner || owner.email.toLowerCase() !== identity.email.toLowerCase()) {
    throw new Error("Forbidden: project write access required.");
  }

  return { project, owner, email: identity.email };
}
