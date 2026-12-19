// Node 25+ has its own `localStorage` global (undefined without --localstorage-file). Vitest 4
// only copies jsdom's window keys that Node doesn't already have, so tests got Node's one.
// Use jsdom's storage. Vitest 5 does this itself.
const jsdomWindow = (globalThis as { jsdom?: { window: Window } }).jsdom?.window;
if (jsdomWindow) {
  for (const key of ["localStorage", "sessionStorage"] as const) {
    Object.defineProperty(globalThis, key, { value: jsdomWindow[key], configurable: true, writable: true });
  }
}

// jsdom has no Path2D; the renderer builds theme surface paths with it.
if (typeof globalThis.Path2D === "undefined") {
  class Path2DStub {
    moveTo() {}
    lineTo() {}
    bezierCurveTo() {}
    quadraticCurveTo() {}
    arc() {}
    ellipse() {}
    rect() {}
    roundRect() {}
    closePath() {}
    addPath() {}
  }
  (globalThis as { Path2D?: unknown }).Path2D = Path2DStub;
}
