/** CSV for activity results: RFC 4180 quoting, CRLF, BOM, formula-injection guard. Pure. */
import type { ExportRow } from "./registry";

const FORMULA = /^[=+\-@\t\r]/;

export function csvCell(v: unknown): string {
  let s = v === null || v === undefined ? "" : String(v);
  if (FORMULA.test(s)) s = "'" + s;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** Rows to a CSV string with a BOM (Excel opens UTF-8 correctly). */
export function toCsv(rows: ReadonlyArray<ReadonlyArray<unknown>>): string {
  return "﻿" + rows.map((r) => r.map(csvCell).join(",")).join("\r\n") + "\r\n";
}

/** Default CSV from export rows: header `item,value`. */
export function rowsToCsv(rows: readonly ExportRow[]): string {
  return toCsv([["item", "value"], ...rows.map((r) => [r.text, r.value ?? ""])]);
}
