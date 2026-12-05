import { ShapeIcon } from "../ShapeIcon";

/** Outline icon for a shape kind, drawn from the same geometry the canvas uses. */
export function ShapeGlyph({ kind, size = 20 }: { kind: string; size?: number }) {
  let el;
  if (kind === "text") el = <path d="M5 7V5h14v2M12 5v14M9 19h6" />;
  else if (kind === "sticky") el = <path d="M4.5 4.5h15v9.5l-5.5 5.5H4.5zM14 19.5V14h5.5" />;
  else if (kind === "sticky-wide") el = <path d="M2.5 7.5h19v6.5l-4 4H2.5zM17.5 18v-4h4" />;
  else return <ShapeIcon geo={kind} size={size} />;
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.7}
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      {el}
    </svg>
  );
}
