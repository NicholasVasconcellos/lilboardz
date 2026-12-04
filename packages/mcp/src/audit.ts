/** Audit log: who changed what, through which client. Never logs tokens, board content, or raw board ids. */
import { createHash } from 'node:crypto';

/** Stable, non-reversible label for a board in logs (board ids are secrets in link mode). */
export function auditBoardId(id: string): string {
  return 'b_' + createHash('sha256').update('open-board:audit:' + id).digest('hex').slice(0, 12);
}

export interface AuditEvent {
  user: string; client: string; board?: string; tool: string;
  ok: boolean; code?: string; created?: number; updated?: number; deleted?: number; ms?: number;
}
export type AuditSink = (e: AuditEvent & { ts: string }) => void;
export const stderrAudit: AuditSink = (e) => process.stderr.write(JSON.stringify({ audit: e }) + '\n');
