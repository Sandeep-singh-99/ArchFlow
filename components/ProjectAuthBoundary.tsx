"use client";

import { useClerk, useUser } from "@clerk/nextjs";
import { useConvexAuth } from "convex/react";
import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";

export default function ProjectAuthBoundary({ children, fallback }: { children: ReactNode; fallback?: ReactNode }) {
  const { isLoaded, user } = useUser();
  const { isLoading, isAuthenticated } = useConvexAuth();
  const { openUserProfile, redirectToSignIn } = useClerk();

  // Clerk can finish signing in before Convex accepts the session token.
  if (!isLoaded || isLoading) {
    return fallback ?? <p role="status" className="p-6 text-sm text-muted-foreground">Connecting to your workspace…</p>;
  }

  const verified = user?.primaryEmailAddress?.verification.status === "verified";
  if (isAuthenticated && verified) return children;

  const needsVerification = user && !verified;
  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-4 p-6 text-center">
      <p role="alert">
        {needsVerification
          ? "Verify your primary email address to access your projects."
          : "Your workspace session could not be verified."}
      </p>
      {needsVerification ? (
        <Button onClick={() => openUserProfile()}>Manage email addresses</Button>
      ) : user ? (
        <Button onClick={() => window.location.reload()}>Reconnect</Button>
      ) : (
        <Button onClick={() => void redirectToSignIn()}>Sign in</Button>
      )}
    </main>
  );
}
