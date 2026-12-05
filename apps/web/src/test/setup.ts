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
