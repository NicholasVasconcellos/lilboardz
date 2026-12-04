export type BoardErrorCode =
  | 'invalid_input' | 'not_found' | 'conflict' | 'locked' | 'forbidden'
  | 'limit_exceeded' | 'rate_limited' | 'unavailable' | 'script_error' | 'timeout';

/** Errors safe to show to the model. Never put secrets or stack traces in the message. */
export class BoardError extends Error {
  constructor(readonly code: BoardErrorCode, message: string) {
    super(message);
    this.name = 'BoardError';
  }
}
