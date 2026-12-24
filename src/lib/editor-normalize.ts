import type { TiptapDoc, TiptapNode } from "./types";

const INVISIBLE_OR_WS = /[\s\u00A0\u200B\uFEFF]+/g;

/**
 * True only for a paragraph node containing no visible content (no text other
 * than whitespace / NBSP / ZWSP / BOM, and no inline nodes other than
 * hardBreak). Headings, blockquotes, lists, horizontal rules, and scene-break
 * lines such as `* * *`, `***`, `---`, or `—` are never treated as empty.
 */
export function isEmptyParagraphNode(node: TiptapNode | null | undefined): boolean {
  if (!node || node.type !== "paragraph") return false;
  if (!Array.isArray(node.content) || node.content.length === 0) return true;
  return node.content.every((child) => {
    if (child.type === "hardBreak") return true;
    if (child.type === "text") {
      return (child.text ?? "").replace(INVISIBLE_OR_WS, "") === "";
    }
    return false;
  });
}

export interface NormalizeSequenceResult<T> {
  blocks: T[];
  changed: boolean;
  mode: "none" | "systematic" | "cap";
  firstRemoved: boolean;
  lastRemoved: boolean;
}

/**
 * Normalize empty paragraphs in a sequence of top-level blocks.
 *
 * Exact threshold / rule (owner rule 2026-12-24):
 * - Count inter-block gaps G between consecutive non-empty blocks.
 * - Count filledGaps = number of those gaps that contain >= 1 empty paragraph.
 * - Systematic paste spacing: if filledGaps >= 2 AND filledGaps / G >= 0.6
 *   (at least 3 non-empty blocks with >= 2 empty-paragraph gaps, and at least
 *   60% of gaps empty), collapse ALL internal empty paragraphs to none (0).
 * - Otherwise (isolated intentional blanks): preserve each internal gap,
 *   capped at 1 empty paragraph in a row (keeping the first empty node).
 * - Leading and trailing empty paragraphs are trimmed when trimEdges is true
 *   (default). Every non-empty block reference is preserved verbatim in order.
 */
export function normalizeBlockSequence<T>(
  blocks: readonly T[],
  isEmpty: (block: T) => boolean,
  opts?: { trimEdges?: boolean }
): NormalizeSequenceResult<T> {
  const trimEdges = opts?.trimEdges !== false;
  const nonEmptyIndices: number[] = [];
  for (let i = 0; i < blocks.length; i++) {
    if (!isEmpty(blocks[i])) nonEmptyIndices.push(i);
  }

  if (nonEmptyIndices.length === 0) {
    if (blocks.length <= 1) {
      return {
        blocks: blocks as T[],
        changed: false,
        mode: "none",
        firstRemoved: false,
        lastRemoved: false,
      };
    }
    return {
      blocks: [blocks[0]],
      changed: true,
      mode: "cap",
      firstRemoved: false,
      lastRemoved: true,
    };
  }

  const first = nonEmptyIndices[0];
  const last = nonEmptyIndices[nonEmptyIndices.length - 1];
  const totalGaps = nonEmptyIndices.length - 1;
  let filledGaps = 0;

  for (let i = 0; i < totalGaps; i++) {
    const gapCount = nonEmptyIndices[i + 1] - nonEmptyIndices[i] - 1;
    if (gapCount >= 1) filledGaps++;
  }

  const isSystematic = filledGaps >= 2 && totalGaps > 0 && filledGaps / totalGaps >= 0.6;
  const mode: "none" | "systematic" | "cap" =
    filledGaps === 0 ? "none" : isSystematic ? "systematic" : "cap";

  const out: T[] = [];
  if (!trimEdges && first > 0) {
    out.push(blocks[0]);
  }

  for (let i = 0; i < nonEmptyIndices.length; i++) {
    const idx = nonEmptyIndices[i];
    out.push(blocks[idx]);
    if (i < totalGaps) {
      const nextIdx = nonEmptyIndices[i + 1];
      const gapCount = nextIdx - idx - 1;
      if (!isSystematic && gapCount >= 1) {
        out.push(blocks[idx + 1]);
      }
    }
  }

  if (!trimEdges && last < blocks.length - 1) {
    out.push(blocks[last + 1]);
  }

  const firstRemoved = trimEdges && first > 0;
  const lastRemoved = trimEdges && last < blocks.length - 1;
  const unchanged =
    out.length === blocks.length && out.every((b, i) => b === blocks[i]);

  if (unchanged) {
    return {
      blocks: blocks as T[],
      changed: false,
      mode,
      firstRemoved: false,
      lastRemoved: false,
    };
  }

  return {
    blocks: out,
    changed: true,
    mode,
    firstRemoved,
    lastRemoved,
  };
}

/**
 * Normalize a chapter Tiptap document before save/preview. Returns the exact
 * input object reference when nothing changes so clean chapters stay
 * byte-equivalent across saves.
 */
export function normalizeChapterDoc(doc: TiptapDoc): TiptapDoc {
  if (!doc || doc.type !== "doc" || !Array.isArray(doc.content)) return doc;
  const result = normalizeBlockSequence(doc.content, isEmptyParagraphNode, {
    trimEdges: true,
  });
  if (!result.changed) return doc;
  return { ...doc, content: result.blocks };
}
