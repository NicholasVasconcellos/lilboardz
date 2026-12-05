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
    comments: (q) => api.comments((q ?? {}) as Parameters<BoardApi['comments']>[0]),
    comment: (i) => api.comment((i ?? {}) as Parameters<BoardApi['comment']>[0]),
    reply: (id, text) => api.reply(String(id), text as string),
    resolveComment: (id, r) => api.resolveComment(String(id), r !== false),
    deleteComment: (id) => api.deleteComment(String(id)),
    arrange: (ids, o) => api.arrange(ids as string[], (o ?? {}) as Parameters<BoardApi['arrange']>[1]),
  };
}
