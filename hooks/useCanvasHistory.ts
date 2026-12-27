"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { Edge, Node } from "@xyflow/react";

interface Snapshot {
  nodes: Node[];
  edges: Edge[];
}

const MAX_HISTORY = 50;

function fingerprint(nodes: Node[], edges: Edge[]): string {
  // Include position + data + edge endpoints so moves, renames, and link edits are captured
  return JSON.stringify({
    n: nodes.map((n) => [n.id, Math.round(n.position.x), Math.round(n.position.y), n.type, n.data]),
    e: edges.map((e) => [e.id, e.source, e.target, e.sourceHandle, e.targetHandle, e.label]),
  });
}

export function useCanvasHistory(
  nodes: Node[],
  edges: Edge[],
  onApply: (snapshot: Snapshot) => void
) {
  const pastRef = useRef<Snapshot[]>([]);
  const futureRef = useRef<Snapshot[]>([]);
  const lastFpRef = useRef<string | null>(null);
  const lastSnapRef = useRef<Snapshot | null>(null);
  const isRestoringRef = useRef(false);
  const onApplyRef = useRef(onApply);

  const [canUndo, setCanUndo] = useState(false);
  const [canRedo, setCanRedo] = useState(false);

  useEffect(() => {
    onApplyRef.current = onApply;
  }, [onApply]);

  const syncFlags = useCallback(() => {
    setCanUndo(pastRef.current.length > 0);
    setCanRedo(futureRef.current.length > 0);
  }, []);

  // Debounced capture collapses rapid drags/typing into a single undo step
  useEffect(() => {
    const timer = setTimeout(() => {
      const fp = fingerprint(nodes, edges);
      if (isRestoringRef.current) {
        isRestoringRef.current = false;
        lastFpRef.current = fp;
        lastSnapRef.current = { nodes: structuredClone(nodes), edges: structuredClone(edges) };
        return;
      }
      if (lastFpRef.current === null) {
        lastFpRef.current = fp;
        lastSnapRef.current = { nodes: structuredClone(nodes), edges: structuredClone(edges) };
        return;
      }
      if (fp === lastFpRef.current) return;

      if (lastSnapRef.current) {
        pastRef.current = [...pastRef.current.slice(-(MAX_HISTORY - 1)), lastSnapRef.current];
        futureRef.current = [];
        syncFlags();
      }
      lastFpRef.current = fp;
      lastSnapRef.current = { nodes: structuredClone(nodes), edges: structuredClone(edges) };
    }, 300);

    return () => clearTimeout(timer);
  }, [nodes, edges, syncFlags]);

  const undo = useCallback(() => {
    const previous = pastRef.current.pop();
    if (!previous) return;
    if (lastSnapRef.current) {
      futureRef.current.push(lastSnapRef.current);
    }
    isRestoringRef.current = true;
    lastSnapRef.current = previous;
    lastFpRef.current = fingerprint(previous.nodes, previous.edges);
    syncFlags();
    onApplyRef.current({
      nodes: structuredClone(previous.nodes),
      edges: structuredClone(previous.edges),
    });
  }, [syncFlags]);

  const redo = useCallback(() => {
    const next = futureRef.current.pop();
    if (!next) return;
    if (lastSnapRef.current) {
      pastRef.current.push(lastSnapRef.current);
    }
    isRestoringRef.current = true;
    lastSnapRef.current = next;
    lastFpRef.current = fingerprint(next.nodes, next.edges);
    syncFlags();
    onApplyRef.current({
      nodes: structuredClone(next.nodes),
      edges: structuredClone(next.edges),
    });
  }, [syncFlags]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return;
      }
      const mod = e.ctrlKey || e.metaKey;
      if (!mod) return;
      const key = e.key.toLowerCase();
      if (key === "z" && !e.shiftKey) {
        e.preventDefault();
        undo();
      } else if (key === "y" || (key === "z" && e.shiftKey)) {
        e.preventDefault();
        redo();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [undo, redo]);

  return { canUndo, canRedo, undo, redo };
}
