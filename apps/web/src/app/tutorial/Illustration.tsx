/**
 * Small pictures on the coach card: what the hand does. Inline SVG drawn with theme
 * colors; CSS moves the pointer. `still` (reduced motion) shows the end pose with a
 * drawn arrow instead.
 */
import type { StepDef } from "./kit";

type Kind = NonNullable<StepDef["demo"]>;

const W = 120, H = 72;

function Cursor({ x, y }: { x: number; y: number }) {
  return <path className="ob-coach-cursor" d={`M${x} ${y}l0 14l4 -4l3 6l2 -1l-3 -6l5 0z`} />;
}

function Motion({ from, to, still, kind }: { from: [number, number]; to: [number, number]; still: boolean; kind: string }) {
  const [x0, y0] = from, [x1, y1] = to;
  if (still) {
    return (
      <>
        <path className="ob-coach-trail" d={`M${x0} ${y0}L${x1 - 4} ${y1 - 2}`} markerEnd="url(#ob-coach-head)" />
        <Cursor x={x1} y={y1} />
      </>
    );
  }
  return (
    <g className={`ob-coach-move ob-coach-move-${kind}`} style={{ ["--dx" as string]: `${x1 - x0}px`, ["--dy" as string]: `${y1 - y0}px` }}>
      <Cursor x={x0} y={y0} />
    </g>
  );
}

export function Illustration({ kind, still }: { kind: Kind; still: boolean }) {
  let body: React.ReactNode;
  switch (kind) {
    case "click":
      body = (
        <>
          <rect className="ob-coach-shape" x={36} y={18} width={48} height={32} rx={6} />
          <circle className={still ? "ob-coach-tap is-still" : "ob-coach-tap"} cx={60} cy={34} r={9} />
          <Cursor x={60} y={34} />
        </>
      );
      break;
    case "drag":
      body = (
        <>
          <rect className="ob-coach-shape is-ghost" x={14} y={20} width={36} height={28} rx={5} />
          <rect className={still ? "ob-coach-shape" : "ob-coach-shape ob-coach-slide"} x={still ? 70 : 14} y={20} width={36} height={28} rx={5} />
          <Motion from={[32, 34]} to={[88, 34]} still={still} kind="drag" />
        </>
      );
      break;
    case "drag-handle":
      body = (
        <>
          <rect className="ob-coach-shape is-ghost" x={24} y={14} width={44} height={30} rx={4} />
          <rect className={still ? "ob-coach-shape" : "ob-coach-shape ob-coach-grow"} x={24} y={14} width={still ? 66 : 44} height={still ? 44 : 30} rx={4} />
          <Motion from={[68, 44]} to={[90, 58]} still={still} kind="handle" />
        </>
      );
      break;
    case "marquee":
      body = (
        <>
          <rect className="ob-coach-shape" x={22} y={18} width={20} height={18} rx={3} />
          <rect className="ob-coach-shape" x={52} y={26} width={20} height={18} rx={3} />
          <rect className="ob-coach-shape" x={38} y={44} width={20} height={18} rx={3} />
          <rect className={still ? "ob-coach-box" : "ob-coach-box ob-coach-sweep"} x={14} y={10} width={66} height={58} />
          <Motion from={[14, 10]} to={[80, 66]} still={still} kind="marquee" />
        </>
      );
      break;
    case "keys":
      body = (
        <>
          <rect className={still ? "ob-coach-key" : "ob-coach-key ob-coach-press"} x={30} y={20} width={26} height={26} rx={5} />
          <rect className={still ? "ob-coach-key" : "ob-coach-key ob-coach-press is-late"} x={64} y={20} width={26} height={26} rx={5} />
          <rect className="ob-coach-key is-wide" x={22} y={52} width={76} height={10} rx={3} />
        </>
      );
      break;
  }
  return (
    <svg className="ob-coach-pic" viewBox={`0 0 ${W} ${H}`} width={W} height={H} aria-hidden="true" focusable="false">
      <defs>
        <marker id="ob-coach-head" viewBox="0 0 8 8" refX="6" refY="4" markerWidth="6" markerHeight="6" orient="auto">
          <path d="M0 0L8 4L0 8z" className="ob-coach-headfill" />
        </marker>
      </defs>
      {body}
    </svg>
  );
}
