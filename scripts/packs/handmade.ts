/**
 * Shape packs drawn for this project (MIT, same as the app): UML notation.
 * All single-color, using currentColor so the color picker recolors them.
 */
const S = (vb: string, body: string, extra = "") =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vb}" fill="none" stroke="currentColor" stroke-width="3" stroke-linejoin="round" stroke-linecap="round"${extra}>${body}</svg>`;

export interface HandShape { id: string; name: string; tags: string[]; svg: string }

export const UML: HandShape[] = [
  { id: "class", name: "Class", tags: ["class", "object", "structure"], svg: S("0 0 120 100", `<rect x="2" y="2" width="116" height="96"/><path d="M2 26h116M2 62h116"/>`) },
  { id: "interface", name: "Interface", tags: ["interface", "class"], svg: S("0 0 120 100", `<rect x="2" y="2" width="116" height="96"/><path d="M2 34h116M2 66h116"/><path d="M40 12h40" stroke-dasharray="3 4"/>`) },
  { id: "object", name: "Object", tags: ["object", "instance"], svg: S("0 0 120 60", `<rect x="2" y="2" width="116" height="56"/><path d="M30 38h60"/>`) },
  { id: "actor", name: "Actor", tags: ["actor", "user", "person", "use case", "stick figure"], svg: S("0 0 40 72", `<circle cx="20" cy="10" r="8"/><path d="M20 18v26M4 28h32M20 44L6 70M20 44l14 26"/>`) },
  { id: "use-case", name: "Use case", tags: ["use case", "ellipse"], svg: S("0 0 120 64", `<ellipse cx="60" cy="32" rx="58" ry="30"/>`) },
  { id: "system-boundary", name: "System boundary", tags: ["system", "boundary", "use case"], svg: S("0 0 160 200", `<rect x="2" y="2" width="156" height="196" rx="4"/><path d="M2 26h156"/>`) },
  { id: "package", name: "Package", tags: ["package", "folder", "namespace"], svg: S("0 0 120 90", `<path d="M2 16V2h44v14M2 16h116v72H2z"/>`) },
  { id: "component", name: "Component", tags: ["component", "module"], svg: S("0 0 120 80", `<rect x="10" y="2" width="108" height="76"/><rect x="2" y="16" width="16" height="10"/><rect x="2" y="40" width="16" height="10"/>`) },
  { id: "node", name: "Node", tags: ["node", "deployment", "server", "3d box"], svg: S("0 0 120 90", `<path d="M2 18h100v70H2zM2 18L18 2h100L102 18M118 2v70l-16 16"/>`) },
  { id: "note", name: "Note", tags: ["note", "comment"], svg: S("0 0 100 70", `<path d="M2 2h80l16 16v50H2z"/><path d="M82 2v16h16"/>`) },
  { id: "lifeline", name: "Lifeline", tags: ["sequence", "lifeline", "participant"], svg: S("0 0 100 200", `<rect x="2" y="2" width="96" height="36"/><path d="M50 38v160" stroke-dasharray="6 5"/>`) },
  { id: "activation", name: "Activation bar", tags: ["sequence", "activation", "execution"], svg: S("0 0 20 100", `<rect x="2" y="2" width="16" height="96"/>`) },
  { id: "initial-state", name: "Initial state", tags: ["state", "activity", "start", "initial"], svg: S("0 0 40 40", `<circle cx="20" cy="20" r="16" fill="currentColor"/>`) },
  { id: "final-state", name: "Final state", tags: ["state", "activity", "end", "final"], svg: S("0 0 40 40", `<circle cx="20" cy="20" r="17"/><circle cx="20" cy="20" r="11" fill="currentColor"/>`) },
  { id: "state", name: "State", tags: ["state", "rounded"], svg: S("0 0 120 64", `<rect x="2" y="2" width="116" height="60" rx="18"/>`) },
  { id: "composite-state", name: "Composite state", tags: ["state", "composite"], svg: S("0 0 120 90", `<rect x="2" y="2" width="116" height="86" rx="14"/><path d="M2 24h116"/>`) },
  { id: "decision", name: "Decision / merge", tags: ["activity", "decision", "merge", "diamond"], svg: S("0 0 64 64", `<path d="M32 4l28 28-28 28L4 32z"/>`) },
  { id: "fork-join", name: "Fork / join bar", tags: ["activity", "fork", "join", "bar", "sync"], svg: S("0 0 120 12", `<rect x="1" y="1" width="118" height="10" fill="currentColor"/>`) },
  { id: "action", name: "Action", tags: ["activity", "action"], svg: S("0 0 120 60", `<rect x="2" y="2" width="116" height="56" rx="16"/>`) },
  { id: "send-signal", name: "Send signal", tags: ["activity", "signal", "send"], svg: S("0 0 120 60", `<path d="M2 2h96l20 28-20 28H2z"/>`) },
  { id: "accept-event", name: "Accept event", tags: ["activity", "event", "accept", "receive"], svg: S("0 0 120 60", `<path d="M2 2h116v56H2l20-28z"/>`) },
  { id: "provided-interface", name: "Provided interface (lollipop)", tags: ["interface", "lollipop", "provided"], svg: S("0 0 80 40", `<path d="M2 20h52"/><circle cx="64" cy="20" r="12"/>`) },
  { id: "required-interface", name: "Required interface (socket)", tags: ["interface", "socket", "required"], svg: S("0 0 80 40", `<path d="M2 20h52M70 6a14 14 0 0 0 0 28"/>`) },
  { id: "database", name: "Database", tags: ["database", "storage", "cylinder"], svg: S("0 0 64 72", `<ellipse cx="32" cy="10" rx="28" ry="8"/><path d="M4 10v52c0 4.4 12.5 8 28 8s28-3.6 28-8V10"/>`) },
];
