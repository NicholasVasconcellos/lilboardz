/** Audit log: who changed what, through which client. Never logs tokens or board content. */
export interface AuditEvent {
  user: string; client: string; board?: string; tool: string;
  ok: boolean; code?: string; created?: number; updated?: number; deleted?: number; ms?: number;
}
export type AuditSink = (e: AuditEvent & { ts: string }) => void;
export const stderrAudit: AuditSink = (e) => process.stderr.write(JSON.stringify({ audit: e }) + '\n');
