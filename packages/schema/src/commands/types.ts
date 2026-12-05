/**
 * Text commands (`#swimlane vertical, Design, Build, Ship`): shared types.
 *
 * Pure data, no DOM, no yjs. The web app and the MCP server both turn a `Plan`
 * into records with their own defaults (see docs/plans/r3/09-text-commands.md).
 */
import type { ConnectionSide, ShapeType } from "../index";

export type PlanShapeType = Extract<ShapeType, "sticky" | "text" | "geo" | "frame" | "arrow">;

export interface PlanShape {
  /** Unique within the plan, e.g. "pool", "lane:0". */
  ref: string;
  /** Ref of a frame earlier in `shapes`. */
  parent?: string;
  type: PlanShapeType;
  /** Relative to the plan's top-left (0,0). */
  x: number;
  y: number;
  /** Partial props: w/h for sticky, geo, frame; w for text; start/end for arrow. */
  props: Record<string, unknown>;
}

export interface PlanLink {
  from: string;
  to: string;
  fromSide: ConnectionSide;
  toSide: ConnectionSide;
  props?: Record<string, unknown>;
}

export interface Plan {
  shapes: PlanShape[];
  links: PlanLink[];
  bounds: { w: number; h: number };
  /** Refs to select after the run. */
  select: string[];
}

export type ParamType =
  | { kind: "enum"; values: readonly string[]; aliases?: Readonly<Record<string, string>> }
  | { kind: "int"; min: number; max: number }
  | { kind: "text"; maxLen: number }
  | { kind: "color" }
  | { kind: "bool" };

export type ParamValue = string | number | boolean | readonly string[];

export interface ParamSpec {
  name: string;
  aliases?: readonly string[];
  type: ParamType;
  doc: string;
  positional: boolean;
  /** Only on the last positional, type text: takes every remaining token. */
  rest?: boolean;
  default?: ParamValue;
  /** Shown instead of `default` when the default depends on other args. */
  defaultDoc?: string;
}

export interface CommandSpec {
  name: string;
  aliases: readonly string[];
  summary: string;
  /** Toast noun: "Added swimlanes (4 items)". */
  noun: string;
  params: readonly ParamSpec[];
  /** Pure; may add warnings/errors to `out`. */
  build(args: Readonly<Record<string, unknown>>, out: Diagnostics): Plan;
}

export interface Span {
  start: number;
  end: number;
}

export interface Diagnostic extends Span {
  param?: string;
  message: string;
}

export interface Diagnostics {
  errors: Diagnostic[];
  warnings: Diagnostic[];
}

export interface Token extends Span {
  /** Source text of the whole token (trimmed). */
  raw: string;
  /** Value with escapes resolved (the part after `key=` when there is a key). */
  value: string;
  /** The value was written in double quotes. */
  quoted: boolean;
  /** Unquoted `key=` prefix, when present. */
  key?: string;
  keySpan?: Span;
  valueSpan: Span;
  /** The whole slot between separators (untrimmed): from after the previous comma to the next. */
  slot: Span;
}

export interface Scan {
  sigil: Span | null;
  name: string;
  nameSpan: Span;
  args: Token[];
  hasSpaceAfterName: boolean;
  errors: Diagnostic[];
}
