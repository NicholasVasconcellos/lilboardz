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
    info: () => api.info(),
    setInfo: (patch) => api.setInfo((patch ?? {}) as Parameters<BoardApi['setInfo']>[0]),
    reverse: (ids) => api.reverse(ids as string[]),
    next: (id, dir, o) => api.next(String(id), dir as Parameters<BoardApi['next']>[1], (o ?? {}) as Parameters<BoardApi['next']>[2]),
    comments: (id) => api.comments(String(id)),
    comment: (id, text) => api.comment(String(id), String(text)),
    uncomment: (id, cid) => api.uncomment(String(id), String(cid)),
    arrange: (ids, o) => api.arrange(ids as string[], (o ?? {}) as Parameters<BoardApi['arrange']>[1]),
    group: (ids) => api.group(ids as string[]),
    ungroup: (ids) => api.ungroup(ids as string[]),
    groupMembers: (ids) => api.groupMembers(ids as string[]),
    lock: (ids, on) => api.lock(ids as string[], on === undefined ? true : Boolean(on)),
    align: (ids, kind) => api.align(ids as string[], kind as Parameters<BoardApi['align']>[1]),
    distribute: (ids, axis) => api.distribute(ids as string[], axis as 'x' | 'y'),
    frame: (ids, o) => api.frame(ids as string[], (o ?? {}) as Parameters<BoardApi['frame']>[1]),
  };
}
