import RBush from "rbush";
import type { Box } from "./camera";

interface Item {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  id: string;
}

/** R-tree of shape bounds, used for culling, hit-testing, marquee and snapping. */
export class SpatialIndex {
  private tree = new RBush<Item>(16);
  private items = new Map<string, Item>();

  private toItem(id: string, b: Box): Item {
    return { id, minX: b.x, minY: b.y, maxX: b.x + b.w, maxY: b.y + b.h };
  }

  load(entries: Array<[string, Box]>) {
    this.clear();
    const items = entries.map(([id, b]) => this.toItem(id, b));
    for (const it of items) this.items.set(it.id, it);
    this.tree.load(items);
  }

  set(id: string, b: Box) {
    this.remove(id);
    const it = this.toItem(id, b);
    this.items.set(id, it);
    this.tree.insert(it);
  }

  remove(id: string) {
    const it = this.items.get(id);
    if (!it) return;
    this.tree.remove(it);
    this.items.delete(id);
  }

  has(id: string) {
    return this.items.has(id);
  }

  query(b: Box): string[] {
    return this.tree.search({ minX: b.x, minY: b.y, maxX: b.x + b.w, maxY: b.y + b.h }).map((i) => i.id);
  }

  clear() {
    this.tree.clear();
    this.items.clear();
  }

  get size() {
    return this.items.size;
  }
}
