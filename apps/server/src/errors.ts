import type { ApiErrorCode } from '@mamalik/shared';

/** An expected failure with an HTTP status and a stable code the client can translate. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: ApiErrorCode,
    message: string = code,
  ) {
    super(message);
  }
}
