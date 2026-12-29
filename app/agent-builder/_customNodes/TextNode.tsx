"use client";

import React, { memo, useState, useEffect, useRef, useContext } from "react";
import type { Node } from "@xyflow/react";
import { WorkflowContext } from "@/context/WorkflowContext";

export interface TextNodeData {
  label?: string;
  text?: string;
  fontSize?: "sm" | "base" | "lg" | "xl" | "2xl" | number;
  color?: "default" | "muted" | "blue" | "emerald" | "amber" | "purple" | "rose";
  isBold?: boolean;
  isItalic?: boolean;
  textAlign?: "left" | "center" | "right";
  hasBackground?: boolean;
}

const FONT_SIZE_MAP: Record<string, number> = { sm: 14, base: 20, lg: 30, xl: 42, "2xl": 56 };
const clampFont = (n: number) => Math.min(200, Math.max(10, Math.round(n)));
const toFontPx = (v?: TextNodeData["fontSize"]) =>
  typeof v === "number" && Number.isFinite(v) ? clampFont(v) : FONT_SIZE_MAP[v || "base"] ?? 20;

const CORNERS = [
  { key: "nw", cls: "-top-1.5 -left-1.5 cursor-nwse-resize", origin: "bottom right" },
  { key: "ne", cls: "-top-1.5 -right-1.5 cursor-nesw-resize", origin: "bottom left" },
  { key: "sw", cls: "-bottom-1.5 -left-1.5 cursor-nesw-resize", origin: "top right" },
  { key: "se", cls: "-bottom-1.5 -right-1.5 cursor-nwse-resize", origin: "top left" },
] as const;

function TextNode({ id, data, selected }: { id: string; data: TextNodeData; selected?: boolean }) {
  const { setAddedNodes, setSelectedNode } = useContext(WorkflowContext) || {};
  const externalText = data?.text ?? data?.label ?? "Text note";
  const [draftText, setDraftText] = useState(externalText);
  const [isEditing, setIsEditing] = useState(false);
  const boxRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const dragRef = useRef<{ fontSize: number; startDist: number; ax: number; ay: number; ratio: number } | null>(null);
  const text = isEditing ? draftText : externalText;

  useEffect(() => {
    if (isEditing && textareaRef.current) {
      textareaRef.current.focus();
      const len = textareaRef.current.value.length;
      textareaRef.current.setSelectionRange(len, len);
    }
  }, [isEditing]);

  const patchNode = (patch: Partial<TextNodeData>) => {
    const apply = (n: Node) => (n.id === id ? { ...n, data: { ...n.data, ...patch } } : n);
    setAddedNodes?.((nodes: Node[]) => (nodes || []).map(apply));
    setSelectedNode?.((prev: Node | null) => (prev ? apply(prev) : prev));
  };

  const commitText = (val: string) => {
    const finalVal = val.trim().length > 0 ? val : "Text note";
    setDraftText(finalVal);
    if (finalVal !== externalText) {
      patchNode({ text: finalVal, label: finalVal.slice(0, 30) });
    }
  };

  const fontSizePx = toFontPx(data?.fontSize);
  const fontStyle: React.CSSProperties = {
    fontSize: `${fontSizePx}px`,
    lineHeight: fontSizePx >= 42 ? 1.1 : 1.25,
  };
  const weightClass =
    data?.isBold !== undefined
      ? data.isBold ? "font-bold" : "font-normal"
      : fontSizePx >= 42 ? "font-extrabold tracking-tight" : fontSizePx >= 28 ? "font-bold tracking-tight" : "font-medium";

  const colorClass = {
    default: "text-foreground",
    muted: "text-muted-foreground",
    blue: "text-blue-500 dark:text-blue-400",
    emerald: "text-emerald-500 dark:text-emerald-400",
    amber: "text-amber-500 dark:text-amber-400",
    purple: "text-purple-500 dark:text-purple-400",
    rose: "text-rose-500 dark:text-rose-400",
  }[data?.color || "default"];

  const alignClass = { left: "text-left", center: "text-center", right: "text-right" }[data?.textAlign || "left"];

  const onCornerDown = (e: React.PointerEvent<HTMLDivElement>, corner: (typeof CORNERS)[number]) => {
    e.stopPropagation();
    const box = boxRef.current;
    if (!box) return;
    const rect = box.getBoundingClientRect();
    // Anchor at the opposite corner so the text grows away from it like Excalidraw
    const ax = corner.key.includes("w") ? rect.right : rect.left;
    const ay = corner.key.includes("n") ? rect.bottom : rect.top;
    const startDist = Math.max(10, Math.hypot(e.clientX - ax, e.clientY - ay));
    box.style.transformOrigin = corner.origin;
    dragRef.current = { fontSize: fontSizePx, startDist, ax, ay, ratio: 1 };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const onCornerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    const box = boxRef.current;
    if (!drag || !box) return;
    e.stopPropagation();
    const ratio = Math.max(0.15, Math.hypot(e.clientX - drag.ax, e.clientY - drag.ay) / drag.startDist);
    drag.ratio = ratio;
    box.style.transform = `scale(${ratio})`;
  };

  const onCornerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    const box = boxRef.current;
    dragRef.current = null;
    if (!drag || !box) return;
    e.stopPropagation();
    box.style.transform = "";
    box.style.transformOrigin = "";
    const nextSize = clampFont(drag.fontSize * drag.ratio);
    if (nextSize !== drag.fontSize) {
      patchNode({ fontSize: nextSize });
    }
  };

  return (
    <div
      ref={boxRef}
      className={`group relative w-fit whitespace-nowrap ${
        data?.hasBackground
          ? "p-3.5 rounded-xl border bg-card/90 backdrop-blur-md shadow-md border-border/80"
          : "p-1.5 rounded-lg"
      } ${
        selected || isEditing
          ? "ring-2 ring-primary/40 ring-offset-2 ring-offset-background"
          : "hover:ring-1 hover:ring-border/60"
      }`}
    >
      {selected && !isEditing && CORNERS.map((c) => (
        <div
          key={c.key}
          onPointerDown={(e) => onCornerDown(e, c)}
          onPointerMove={onCornerMove}
          onPointerUp={onCornerUp}
          onPointerCancel={onCornerUp}
          className={`absolute ${c.cls} w-3 h-3 rounded-full bg-background border-2 border-primary nodrag nopan z-30`}
        />
      ))}

      {isEditing ? (
        <div className="grid">
          <div
            style={fontStyle}
            className={`invisible col-start-1 row-start-1 whitespace-pre select-none pointer-events-none p-0 m-0 ${weightClass} ${alignClass} ${data?.isItalic ? "italic" : ""}`}
            aria-hidden="true"
          >
            {text || " "}
          </div>
          <textarea
            ref={textareaRef}
            value={text}
            wrap="off"
            onChange={(e) => setDraftText(e.target.value)}
            onBlur={() => {
              setIsEditing(false);
              commitText(draftText);
            }}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                setIsEditing(false);
                commitText(draftText);
              }
            }}
            style={fontStyle}
            className={`col-start-1 row-start-1 w-full h-full bg-transparent border-0 outline-none ring-0 shadow-none p-0 m-0 resize-none overflow-hidden whitespace-pre nodrag nopan nowheel ${weightClass} ${colorClass} ${alignClass} ${data?.isItalic ? "italic" : ""}`}
          />
        </div>
      ) : (
        <div
          onDoubleClick={(e) => {
            e.stopPropagation();
            setDraftText(externalText);
            setIsEditing(true);
          }}
          style={fontStyle}
          className={`whitespace-pre cursor-text select-none p-0 m-0 ${weightClass} ${colorClass} ${alignClass} ${data?.isItalic ? "italic" : ""}`}
          title="Drag corner to resize, double-click to edit"
        >
          {text}
        </div>
      )}
    </div>
  );
}

export default memo(TextNode);
