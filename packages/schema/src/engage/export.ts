/** Export layout for activity results (stickies in a frame). Pure; shared by web and MCP. */
import type { ColorName } from "../colors";
import { cleanText } from "../text";
import { MAX_EXPORT_STICKIES, MAX_ACTIVITY_TITLE } from "./constants";
import { getKind, parseDef, parseResults, type ExportPlan, type ExportRow } from "./registry";
import { rowsToCsv, toCsv } from "./csv";

export const EXPORT_STICKY = 200;
export const EXPORT_GAP = 20;
export const EXPORT_PAD = 40;
export const EXPORT_COLS = 5;
/** Space between the card and the export frame. */
export const EXPORT_OFFSET = 80;

const STICKY_TEXT_MAX = 2000;

/** Export rows for a def and snapshot data, capped and cleaned; null when there is nothing to export. */
export function exportRowsOf(def: unknown, data: unknown): ExportRow[] | null {
  const d = parseDef(def);
  const kind = d && getKind(d.kind);
  const results = parseResults(def, data);
  if (!d || !kind || results === null) return null;
  try {
    return kind
      .exportRows(d, results)
      .slice(0, MAX_EXPORT_STICKIES)
      .map((r) => {
        const row: ExportRow = { text: cleanText(r.text, STICKY_TEXT_MAX) };
        if (r.color) row.color = r.color;
        if (typeof r.value === "number" && Number.isFinite(r.value)) row.value = r.value;
        return row;
      });
  } catch {
    return null;
  }
}

/** Sticky text for a row: "Option 1 (2)". */
export const stickyText = (r: ExportRow) => (r.value === undefined ? r.text : `${r.text} (${r.value})`);

/**
 * Records to create (relative to the frame's top left). Uses the kind's `exportPlan`
 * when it has one, else a 5-column sticky grid. Null when there are no results.
 */
export function planExport(def: unknown, data: unknown): ExportPlan | null {
  const d = parseDef(def);
  const kind = d && getKind(d.kind);
  const results = parseResults(def, data);
  if (!d || !kind || results === null) return null;
  const name = cleanText(d.title, MAX_ACTIVITY_TITLE);
  if (kind.exportPlan) {
    try {
      const p = kind.exportPlan(d, results);
      return { frame: { ...p.frame, name: cleanText(p.frame.name, 200) || name }, shapes: p.shapes.slice(0, MAX_EXPORT_STICKIES) };
    } catch {
      return null;
    }
  }
  const rows = exportRowsOf(def, data) ?? [];
  const cols = Math.max(1, Math.min(EXPORT_COLS, rows.length));
  const lines = Math.max(1, Math.ceil(rows.length / EXPORT_COLS));
  const step = EXPORT_STICKY + EXPORT_GAP;
  return {
    frame: { name, w: EXPORT_PAD * 2 + cols * step - EXPORT_GAP, h: EXPORT_PAD * 2 + lines * step - EXPORT_GAP },
    shapes: rows.map((r, i) => ({
      type: "sticky" as const,
      x: EXPORT_PAD + (i % EXPORT_COLS) * step,
      y: EXPORT_PAD + Math.floor(i / EXPORT_COLS) * step,
      props: { w: EXPORT_STICKY, h: EXPORT_STICKY, text: stickyText(r), color: (r.color ?? "yellow") as ColorName, size: "m" as const },
    })),
  };
}

/** CSV download for a card: the kind's `csvRows` or `item,value` rows. Null when there are no results. */
export function activityCsv(def: unknown, data: unknown): string | null {
  const d = parseDef(def);
  const kind = d && getKind(d.kind);
  const results = parseResults(def, data);
  if (!d || !kind || results === null) return null;
  if (kind.csvRows) {
    try {
      return toCsv(kind.csvRows(d, results).slice(0, MAX_EXPORT_STICKIES + 1));
    } catch {
      return null;
    }
  }
  const rows = exportRowsOf(def, data);
  return rows ? rowsToCsv(rows) : null;
}

/** A kind's uncapped results from the engage doc (registry `fullResults`), or null. Never throws. */
export function fullResultsOf(engage: import("./doc").EngageDoc, activityId: string, boardDef: unknown): unknown | null {
  const d = parseDef(boardDef);
  const kind = d && getKind(d.kind);
  if (!kind?.fullResults) return null;
  try {
    return kind.fullResults(engage, activityId, boardDef);
  } catch {
    return null;
  }
}
