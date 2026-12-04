export type Role = 'viewer' | 'commenter' | 'editor' | 'owner';

export const SCOPES = {
  read: 'board:read',
  write: 'board:write',
  delete: 'board:delete',
  script: 'board:script',
} as const;
export type Scope = (typeof SCOPES)[keyof typeof SCOPES];

/** Who is calling. Built only from a verified token, never from tool arguments. */
export interface Principal {
  userId: string;
  /** OAuth client (e.g. ChatGPT, Claude, Cursor) for audit logs. */
  clientId: string;
  scopes: Set<string>;
  /** Optional allow-list of board ids baked into the token (narrower than the user's own access). */
  boards?: Set<string>;
  expiresAt: number;
  /** Raw token, kept only to mint the internal sync token; never logged or returned. */
  token?: string;
}

export const ROLE_RANK: Record<Role, number> = { viewer: 0, commenter: 1, editor: 2, owner: 3 };
