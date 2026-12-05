import type { BoardApi } from '../board/api.js';
import type { HostMethods } from './sandbox.js';

/** Map the BoardApi onto plain JSON functions for the sandbox. Nothing else is reachable from scripts. */
export function hostMethods(api: BoardApi): HostMethods {
  return {
    summary: () => api.summary(),
    find: (q) => api.find((q ?? {}) as Parameters<BoardApi['find']>[0]),
    get: (id) => api.get(String(id)),
    connections: (id) => api.connections(id === undefined ? undefined : String(id)),
    create: (s) => api.create(s as Parameters<BoardApi['create']>[0]),
    update: (u) => api.update(u as Parameters<BoardApi['update']>[0]),
    remove: (ids) => api.remove(ids as string[]),
    connect: (a, b, props) => api.connect(String(a), String(b), (props ?? {}) as Record<string, unknown>),
    stickies: (t, o) => api.stickies(t as string[], (o ?? {}) as Parameters<BoardApi['stickies']>[1]),
    reverse: (ids) => api.reverse(ids as string[]),
    next: (id, dir, o) => api.next(String(id), dir as Parameters<BoardApi['next']>[1], (o ?? {}) as Parameters<BoardApi['next']>[2]),
    arrange: (ids, o) => api.arrange(ids as string[], (o ?? {}) as Parameters<BoardApi['arrange']>[1]),
  };
}
