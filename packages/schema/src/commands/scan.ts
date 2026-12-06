/**
 * Tokenizer for text command lines. Hand-written single pass: no regex on the
 * whole input, no eval, never throws. Grammar (docs/plans/r3/09-text-commands.md §3.5):
 *
 *   line   := ws? ("#" | "/") name (ws+ args)? ws?
 *   args   := arg ("," arg)*
 *   arg    := ws? (quoted | bare) ws?  |  ws? key ws? "=" ws? (quoted | bare) ws?
 *   bare   := any chars except ","; "\," is a literal comma; trimmed
 *   quoted := '"' ( [^"\\] | "\\" ["\\,n] )* '"'
 */
import { MAX_LINE } from "./consts";
import type { Diagnostic, Scan, Span, Token } from "./types";

const isWs = (c: string | undefined) => c === " " || c === "\t" || c === "\n" || c === "\r" || c === " ";
const isAlpha = (c: string | undefined) => !!c && ((c >= "a" && c <= "z") || (c >= "A" && c <= "Z"));
const isDigit = (c: string | undefined) => !!c && c >= "0" && c <= "9";
const isNameChar = (c: string | undefined) => isAlpha(c) || isDigit(c) || c === "-";

/** Command names start with a letter or digit (`2x2`), then letters, digits, "-". */
function readName(line: string, i: number): number {
  if (!isAlpha(line[i]) && !isDigit(line[i])) return i;
  while (i < line.length && isNameChar(line[i])) i++;
  return i;
}

interface QuotedRead {
  value: string;
  end: number; // index after the closing quote (or line end)
  closed: boolean;
}

function readQuoted(line: string, i: number): QuotedRead {
  // line[i] === '"'
  let v = "";
  let j = i + 1;
  while (j < line.length) {
    const c = line[j]!;
    if (c === "\\" && j + 1 < line.length) {
      const n = line[j + 1]!;
      if (n === "n") v += "\n";
      else if (n === '"' || n === "\\" || n === ",") v += n;
      else v += c + n;
      j += 2;
      continue;
    }
    if (c === '"') return { value: v, end: j + 1, closed: true };
    v += c;
    j++;
  }
  return { value: v, end: j, closed: false };
}

/** Reads a bare value up to an unescaped comma. Returns the unescaped, trimmed value and its trimmed span. */
function readBare(line: string, i: number): { value: string; span: Span; end: number } {
  let j = i;
  let v = "";
  let lastNonWs = -1;
  let firstNonWs = -1;
  let vLastNonWs = 0; // length of v up to and including the last non-ws char
  while (j < line.length && line[j] !== ",") {
    const c = line[j]!;
    if (c === "\\" && line[j + 1] === ",") {
      if (firstNonWs < 0) firstNonWs = j;
      v += ",";
      lastNonWs = j + 1;
      vLastNonWs = v.length;
      j += 2;
      continue;
    }
    if (!isWs(c)) {
      if (firstNonWs < 0) firstNonWs = j;
      lastNonWs = j;
      v += c;
      vLastNonWs = v.length;
    } else if (firstNonWs >= 0) v += c;
    j++;
  }
  const start = firstNonWs < 0 ? i : firstNonWs;
  const end = firstNonWs < 0 ? i : lastNonWs + 1;
  return { value: v.slice(0, vLastNonWs), span: { start, end }, end: j };
}

/** `key =` at i (identifier, optional ws, "="): returns key end and the index after "=". */
function readKey(line: string, i: number): { keyEnd: number; after: number } | null {
  if (!isAlpha(line[i])) return null;
  let j = i;
  while (j < line.length && isNameChar(line[j])) j++;
  const keyEnd = j;
  while (isWs(line[j])) j++;
  if (line[j] !== "=") return null;
  return { keyEnd, after: j + 1 };
}

function readToken(line: string, i: number, errors: Diagnostic[]): { tok: Token; end: number } {
  let j = i;
  while (isWs(line[j])) j++;
  const start = j;
  let key: string | undefined;
  let keySpan: Span | undefined;
  let afterEq = start;
  const k = readKey(line, j);
  if (k) {
    key = line.slice(j, k.keyEnd);
    keySpan = { start: j, end: k.keyEnd };
    j = afterEq = k.after;
    while (isWs(line[j])) j++;
  }
  if (line[j] === '"') {
    const q = readQuoted(line, j);
    const valueSpan = { start: j, end: q.end };
    if (!q.closed) errors.push({ start: j, end: line.length, message: "missing closing quote" });
    let end = q.end;
    // Anything between the closing quote and the next comma is an error.
    const rest = readBare(line, end);
    if (rest.value) errors.push({ ...rest.span, message: "unexpected text after a quoted value" });
    end = rest.end;
    const tokEnd = rest.value ? rest.span.end : q.end;
    return {
      tok: { start, end: tokEnd, raw: line.slice(start, tokEnd), value: q.value, quoted: true, key, keySpan, valueSpan, slot: { start: i, end } },
      end,
    };
  }
  const b = readBare(line, j);
  const tokEnd = b.value ? b.span.end : key ? afterEq : start;
  const valueSpan = b.value ? b.span : { start: j, end: j };
  return {
    tok: { start, end: tokEnd, raw: line.slice(start, tokEnd), value: b.value, quoted: false, key, keySpan, valueSpan, slot: { start: i, end: b.end } },
    end: b.end,
  };
}

/** Splits a command line into sigil, name and argument tokens. Never throws. */
export function scan(line: string): Scan {
  const errors: Diagnostic[] = [];
  const empty: Scan = { sigil: null, name: "", nameSpan: { start: 0, end: 0 }, args: [], hasSpaceAfterName: false, errors };
  if (typeof line !== "string") {
    errors.push({ start: 0, end: 0, message: "expected a command" });
    return empty;
  }
  if (line.length > MAX_LINE) {
    errors.push({ start: 0, end: line.length, message: `command is too long (max ${MAX_LINE} characters)` });
    return empty;
  }
  let i = 0;
  while (isWs(line[i])) i++;
  let sigil: Span | null = null;
  if (line[i] === "#" || line[i] === "/") {
    sigil = { start: i, end: i + 1 };
    i++;
  }
  const nameStart = i;
  i = readName(line, i);
  const nameSpan = { start: nameStart, end: i };
  const name = line.slice(nameStart, i);
  const out: Scan = { sigil, name, nameSpan, args: [], hasSpaceAfterName: false, errors };
  if (i >= line.length) return out;
  if (isWs(line[i])) out.hasSpaceAfterName = true;
  else {
    errors.push({ start: i, end: i + 1, message: name ? "expected a space after the command name" : "expected a command name" });
  }
  // Only whitespace left: no args.
  let j = i;
  while (isWs(line[j])) j++;
  if (j >= line.length) return out;
  let pos = i;
  for (;;) {
    const { tok, end } = readToken(line, pos, errors);
    out.args.push(tok);
    pos = end;
    if (pos < line.length && line[pos] === ",") {
      pos++;
      continue;
    }
    break;
  }
  return out;
}
