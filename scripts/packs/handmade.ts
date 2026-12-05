/**
 * Shape packs drawn for this project (MIT, same as the app): BPMN and UML notation.
 * All single-color, using currentColor so the color picker recolors them.
 */
const S = (vb: string, body: string, extra = "") =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vb}" fill="none" stroke="currentColor" stroke-width="3" stroke-linejoin="round" stroke-linecap="round"${extra}>${body}</svg>`;

const env = `<path d="M22 25h20v14H22z"/><path d="M22 25l10 8 10-8"/>`;
const clock = `<circle cx="32" cy="32" r="12"/><path d="M32 23v9l6 4"/>`;

export interface HandShape { id: string; name: string; tags: string[]; svg: string }

export const BPMN: HandShape[] = [
  { id: "start-event", name: "Start event", tags: ["event", "start", "circle"], svg: S("0 0 64 64", `<circle cx="32" cy="32" r="28"/>`) },
  { id: "intermediate-event", name: "Intermediate event", tags: ["event", "intermediate"], svg: S("0 0 64 64", `<circle cx="32" cy="32" r="28"/><circle cx="32" cy="32" r="23"/>`) },
  { id: "end-event", name: "End event", tags: ["event", "end", "stop"], svg: S("0 0 64 64", `<circle cx="32" cy="32" r="27" stroke-width="6"/>`) },
  { id: "message-start-event", name: "Message start event", tags: ["event", "message", "start", "email"], svg: S("0 0 64 64", `<circle cx="32" cy="32" r="28"/>${env}`) },
  { id: "message-intermediate-event", name: "Message intermediate event", tags: ["event", "message", "catch"], svg: S("0 0 64 64", `<circle cx="32" cy="32" r="28"/><circle cx="32" cy="32" r="23"/>${env}`) },
  { id: "message-end-event", name: "Message end event", tags: ["event", "message", "end", "throw"], svg: S("0 0 64 64", `<circle cx="32" cy="32" r="27" stroke-width="6"/><path d="M22 25h20v14H22z" fill="currentColor"/><path d="M22 25l10 8 10-8" stroke="#fff"/>`) },
  { id: "timer-start-event", name: "Timer start event", tags: ["event", "timer", "clock", "schedule"], svg: S("0 0 64 64", `<circle cx="32" cy="32" r="28"/>${clock}`) },
  { id: "timer-intermediate-event", name: "Timer intermediate event", tags: ["event", "timer", "wait", "delay"], svg: S("0 0 64 64", `<circle cx="32" cy="32" r="28"/><circle cx="32" cy="32" r="23"/>${clock}`) },
  { id: "error-end-event", name: "Error end event", tags: ["event", "error", "end"], svg: S("0 0 64 64", `<circle cx="32" cy="32" r="27" stroke-width="6"/><path d="M21 42l6-17 7 10 9-12-6 18-7-10z" fill="currentColor"/>`) },
  { id: "signal-event", name: "Signal event", tags: ["event", "signal", "broadcast"], svg: S("0 0 64 64", `<circle cx="32" cy="32" r="28"/><path d="M32 17l13 23H19z"/>`) },
  { id: "escalation-event", name: "Escalation event", tags: ["event", "escalation"], svg: S("0 0 64 64", `<circle cx="32" cy="32" r="28"/><path d="M32 16l10 28-10-9-10 9z"/>`) },
  { id: "terminate-end-event", name: "Terminate end event", tags: ["event", "terminate", "end"], svg: S("0 0 64 64", `<circle cx="32" cy="32" r="27" stroke-width="6"/><circle cx="32" cy="32" r="14" fill="currentColor"/>`) },
  { id: "task", name: "Task", tags: ["activity", "task", "step"], svg: S("0 0 120 80", `<rect x="2" y="2" width="116" height="76" rx="12"/>`) },
  { id: "user-task", name: "User task", tags: ["activity", "task", "user", "human", "person"], svg: S("0 0 120 80", `<rect x="2" y="2" width="116" height="76" rx="12"/><circle cx="19" cy="15" r="5"/><path d="M10 29c0-6 4-9 9-9s9 3 9 9z"/>`) },
  { id: "service-task", name: "Service task", tags: ["activity", "task", "service", "automated", "gear"], svg: S("0 0 120 80", `<rect x="2" y="2" width="116" height="76" rx="12"/><circle cx="19" cy="19" r="4"/><path d="M19 9v4M19 25v4M9 19h4M25 19h4M12 12l3 3M23 23l3 3M26 12l-3 3M15 23l-3 3"/>`) },
  { id: "script-task", name: "Script task", tags: ["activity", "task", "script", "code"], svg: S("0 0 120 80", `<rect x="2" y="2" width="116" height="76" rx="12"/><path d="M13 10h14c-4 4-4 8 0 12s4 8 0 12H13c4-4 4-8 0-12s-4-8 0-12zM15 16h8M15 22h8M15 28h8"/>`) },
  { id: "send-task", name: "Send task", tags: ["activity", "task", "send", "message"], svg: S("0 0 120 80", `<rect x="2" y="2" width="116" height="76" rx="12"/><path d="M10 11h20v13H10z" fill="currentColor"/><path d="M10 11l10 7 10-7" stroke="#fff"/>`) },
  { id: "receive-task", name: "Receive task", tags: ["activity", "task", "receive", "message"], svg: S("0 0 120 80", `<rect x="2" y="2" width="116" height="76" rx="12"/><path d="M10 11h20v13H10z"/><path d="M10 11l10 7 10-7"/>`) },
  { id: "manual-task", name: "Manual task", tags: ["activity", "task", "manual", "hand"], svg: S("0 0 120 80", `<rect x="2" y="2" width="116" height="76" rx="12"/><path d="M9 20v-5h16a2 2 0 0 1 0 4h4a2 2 0 0 1 0 4h-2a2 2 0 0 1 0 4h-2a2 2 0 0 1 0 4H12a3 3 0 0 1-3-3z"/>`) },
  { id: "business-rule-task", name: "Business rule task", tags: ["activity", "task", "rule", "decision", "table"], svg: S("0 0 120 80", `<rect x="2" y="2" width="116" height="76" rx="12"/><path d="M10 10h20v16H10zM10 15h20M17 15v11"/>`) },
  { id: "sub-process", name: "Collapsed sub-process", tags: ["activity", "subprocess", "collapsed"], svg: S("0 0 120 80", `<rect x="2" y="2" width="116" height="76" rx="12"/><rect x="52" y="60" width="16" height="16"/><path d="M60 63v10M55 68h10"/>`) },
  { id: "call-activity", name: "Call activity", tags: ["activity", "call", "reusable"], svg: S("0 0 120 80", `<rect x="3" y="3" width="114" height="74" rx="12" stroke-width="5"/>`) },
  { id: "transaction", name: "Transaction", tags: ["activity", "transaction"], svg: S("0 0 120 80", `<rect x="2" y="2" width="116" height="76" rx="12"/><rect x="7" y="7" width="106" height="66" rx="9"/>`) },
  { id: "event-sub-process", name: "Event sub-process", tags: ["activity", "subprocess", "event"], svg: S("0 0 120 80", `<rect x="2" y="2" width="116" height="76" rx="12" stroke-dasharray="2 5"/>`) },
  { id: "loop-task", name: "Loop task", tags: ["activity", "task", "loop", "repeat"], svg: S("0 0 120 80", `<rect x="2" y="2" width="116" height="76" rx="12"/><path d="M55 70a6 6 0 1 1 6 0M61 70h-3v-3"/>`) },
  { id: "multi-instance-task", name: "Multi-instance task", tags: ["activity", "task", "parallel", "multi"], svg: S("0 0 120 80", `<rect x="2" y="2" width="116" height="76" rx="12"/><path d="M55 62v12M60 62v12M65 62v12"/>`) },
  { id: "exclusive-gateway", name: "Exclusive gateway", tags: ["gateway", "xor", "decision", "diamond"], svg: S("0 0 64 64", `<path d="M32 2l30 30-30 30L2 32z"/><path d="M24 24l16 16M40 24L24 40" stroke-width="4"/>`) },
  { id: "parallel-gateway", name: "Parallel gateway", tags: ["gateway", "and", "parallel", "fork", "join"], svg: S("0 0 64 64", `<path d="M32 2l30 30-30 30L2 32z"/><path d="M32 20v24M20 32h24" stroke-width="4"/>`) },
  { id: "inclusive-gateway", name: "Inclusive gateway", tags: ["gateway", "or", "inclusive"], svg: S("0 0 64 64", `<path d="M32 2l30 30-30 30L2 32z"/><circle cx="32" cy="32" r="11" stroke-width="4"/>`) },
  { id: "event-based-gateway", name: "Event-based gateway", tags: ["gateway", "event"], svg: S("0 0 64 64", `<path d="M32 2l30 30-30 30L2 32z"/><circle cx="32" cy="32" r="14"/><circle cx="32" cy="32" r="11"/><path d="M32 24l8 6-3 9h-10l-3-9z"/>`) },
  { id: "complex-gateway", name: "Complex gateway", tags: ["gateway", "complex"], svg: S("0 0 64 64", `<path d="M32 2l30 30-30 30L2 32z"/><path d="M32 19v26M19 32h26M23 23l18 18M41 23L23 41" stroke-width="4"/>`) },
  { id: "data-object", name: "Data object", tags: ["data", "document", "file"], svg: S("0 0 56 72", `<path d="M2 2h36l16 16v52H2z"/><path d="M38 2v16h16"/>`) },
  { id: "data-input", name: "Data input", tags: ["data", "input"], svg: S("0 0 56 72", `<path d="M2 2h36l16 16v52H2z"/><path d="M38 2v16h16"/><path d="M8 12h10V8l8 7-8 7v-4H8z"/>`) },
  { id: "data-output", name: "Data output", tags: ["data", "output"], svg: S("0 0 56 72", `<path d="M2 2h36l16 16v52H2z"/><path d="M38 2v16h16"/><path d="M8 12h10V8l8 7-8 7v-4H8z" fill="currentColor"/>`) },
  { id: "data-store", name: "Data store", tags: ["data", "store", "database", "cylinder"], svg: S("0 0 64 64", `<ellipse cx="32" cy="10" rx="28" ry="8"/><path d="M4 10v44c0 4.4 12.5 8 28 8s28-3.6 28-8V10"/><path d="M4 16c0 4.4 12.5 8 28 8s28-3.6 28-8M4 22c0 4.4 12.5 8 28 8s28-3.6 28-8"/>`) },
  { id: "pool", name: "Pool", tags: ["pool", "participant", "swimlane"], svg: S("0 0 240 100", `<rect x="2" y="2" width="236" height="96"/><path d="M26 2v96"/>`) },
  { id: "pool-two-lanes", name: "Pool with lanes", tags: ["pool", "lane", "swimlane"], svg: S("0 0 240 120", `<rect x="2" y="2" width="236" height="116"/><path d="M26 2v116M50 2v116M26 60h212"/>`) },
  { id: "group", name: "Group", tags: ["group", "artifact"], svg: S("0 0 120 80", `<rect x="2" y="2" width="116" height="76" rx="10" stroke-dasharray="10 4 2 4"/>`) },
  { id: "text-annotation", name: "Text annotation", tags: ["annotation", "comment", "note"], svg: S("0 0 80 64", `<path d="M20 2H2v60h18"/>`) },
  { id: "message", name: "Message", tags: ["message", "envelope"], svg: S("0 0 64 44", `<path d="M2 2h60v40H2z"/><path d="M2 2l30 22L62 2"/>`) },
  { id: "conversation", name: "Conversation", tags: ["conversation", "hexagon"], svg: S("0 0 64 56", `<path d="M17 2h30l15 26-15 26H17L2 28z"/>`) },
  { id: "choreography-task", name: "Choreography task", tags: ["choreography", "task"], svg: S("0 0 120 80", `<rect x="2" y="2" width="116" height="76" rx="10"/><path d="M2 20h116M2 60h116"/>`) },
];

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
