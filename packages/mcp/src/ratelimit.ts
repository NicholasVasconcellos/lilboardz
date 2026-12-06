/** In-memory token buckets, keyed by user. For multi-node deployments, back this with Redis (design doc stack). */
export class RateLimiter {
  private buckets = new Map<string, { tokens: number; at: number }>();
  constructor(private readonly capacity: number, private readonly refillPerSec: number) {}
  take(key: string, cost = 1): boolean {
    const now = Date.now();
    const b = this.buckets.get(key) ?? { tokens: this.capacity, at: now };
    b.tokens = Math.min(this.capacity, b.tokens + ((now - b.at) / 1000) * this.refillPerSec);
    b.at = now;
    if (b.tokens < cost) { this.buckets.set(key, b); return false; }
    b.tokens -= cost;
    this.buckets.set(key, b);
    if (this.buckets.size > 50_000) this.sweep(now);
    return true;
  }
  /** Take up to `max` whole tokens; returns how many were taken (0 when empty). */
  takeUpTo(key: string, max: number): number {
    let n = max;
    while (n > 0 && !this.take(key, n)) n--;
    return n;
  }
  /** Give back unused tokens from takeUpTo (never above capacity). */
  refund(key: string, n: number) {
    const b = this.buckets.get(key);
    if (b && n > 0) b.tokens = Math.min(this.capacity, b.tokens + n);
  }
  private sweep(now: number) {
    for (const [k, b] of this.buckets) if (now - b.at > 600_000) this.buckets.delete(k);
  }
}
