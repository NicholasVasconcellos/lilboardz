import { getShapeDef, shapeParts, toSvgPath } from "@open-board/shapes";

/** Picker icon for any registered shape, drawn from the same geometry as the board. */
export function ShapeIcon({ geo, size = 22, fill = "none", color = "currentColor" }: { geo: string; size?: number; fill?: string; color?: string }) {
  const def = getShapeDef(geo);
  const [w0, h0] = def.size ?? [160, 110];
  const pad = 2.5;
  const k = (size - pad * 2) / Math.max(w0, h0);
  const w = w0 * k, h = h0 * k;
  const p = shapeParts(geo, w, h);
  const dx = (size - w) / 2, dy = (size - h) / 2;
  const sw = size >= 30 ? 2 : 1.6;
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true" focusable="false"
      fill="none" stroke={color} strokeWidth={sw} strokeLinejoin="round" strokeLinecap="round">
      <path d={toSvgPath(p.body, dx, dy)} fill={def.open ? "none" : fill} strokeDasharray={def.dash ? `${sw * 2} ${sw * 1.6}` : undefined} />
      {p.ink.length > 0 && <path d={toSvgPath(p.ink, dx, dy)} fill={color} stroke="none" fillRule="evenodd" />}
      {p.lines.length > 0 && <path d={toSvgPath(p.lines, dx, dy)} />}
      {p.preview.length > 0 && <path d={toSvgPath(p.preview, dx, dy)} strokeWidth={sw * 0.8} />}
    </svg>
  );
}
