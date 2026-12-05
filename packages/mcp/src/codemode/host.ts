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
    connect: (a, b, props, ends) => api.connect(String(a), String(b), (props ?? {}) as Record<string, unknown>, (ends ?? {}) as Parameters<BoardApi['connect']>[3]),
    setConnectionAnchor: (id, terminal, anchor) => api.setConnectionAnchor(String(id), terminal as 'start' | 'end', anchor as Parameters<BoardApi['setConnectionAnchor']>[2]),
    stickies: (t, o) => api.stickies(t as string[], (o ?? {}) as Parameters<BoardApi['stickies']>[1]),
    shapeKinds: (q) => api.shapeKinds((q ?? {}) as Parameters<BoardApi['shapeKinds']>[0]),
    reverse: (ids) => api.reverse(ids as string[]),
    next: (id, dir, o) => api.next(String(id), dir as Parameters<BoardApi['next']>[1], (o ?? {}) as Parameters<BoardApi['next']>[2]),
    comments: (q) => api.comments((q ?? {}) as Parameters<BoardApi['comments']>[0]),
    comment: (i) => api.comment((i ?? {}) as Parameters<BoardApi['comment']>[0]),
    reply: (id, text) => api.reply(String(id), text as string),
    resolveComment: (id, r) => api.resolveComment(String(id), r !== false),
    moveComment: (id, to) => api.moveComment(String(id), (to ?? {}) as Parameters<BoardApi['moveComment']>[1]),
    deleteComment: (id) => api.deleteComment(String(id)),
    info: () => api.info(),
    // Version history: read-only in scripts (save, rename and restore are separate tools).
    versions: (q) => api.versions((q ?? {}) as Parameters<BoardApi['versions']>[0]),
    version: (id, find) => api.version(String(id), find === undefined || find === null ? undefined : (find as Parameters<BoardApi['version']>[1])),
    themes: () => api.themes(),
    theme: () => api.theme(),
    setTheme: (id, o) => api.setTheme(String(id), (o ?? {}) as Parameters<BoardApi['setTheme']>[1]),
    applyTheme: (o) => api.applyTheme((o ?? {}) as Parameters<BoardApi['applyTheme']>[0]),
    setInfo: (patch) => api.setInfo((patch ?? {}) as Parameters<BoardApi['setInfo']>[0]),
    arrange: (ids, o) => api.arrange(ids as string[], (o ?? {}) as Parameters<BoardApi['arrange']>[1]),
    group: (ids) => api.group(ids as string[]),
    ungroup: (ids) => api.ungroup(ids as string[]),
    groupMembers: (ids) => api.groupMembers(ids as string[]),
    lock: (ids, on) => api.lock(ids as string[], on === undefined ? true : Boolean(on)),
    align: (ids, kind) => api.align(ids as string[], kind as Parameters<BoardApi['align']>[1]),
    distribute: (ids, axis) => api.distribute(ids as string[], axis as 'x' | 'y'),
    frame: (ids, o) => api.frame(ids as string[], (o ?? {}) as Parameters<BoardApi['frame']>[1]),
    rotate: (ids, deg) => api.rotate(ids as string[], deg as number),
    setRotation: (ids, deg) => api.setRotation(ids as string[], deg as number),
    flip: (ids, axis) => api.flip(ids as string[], axis as 'horizontal' | 'vertical'),
  };
}
