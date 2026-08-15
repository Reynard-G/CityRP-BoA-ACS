export class PermissionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PermissionError';
  }
}

export class ValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ValidationError';
  }
}

export class NotFoundError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'NotFoundError';
  }
}

// AggregateError.message alone (e.g. "2 of 5 month(s) failed") loses the individual
// causes; fold their messages in so callers get an actionable string instead of a
// bare count, and never `[object Object]` for a non-Error throw.
export function formatWorkerError(err: unknown): string {
  if (err instanceof AggregateError) {
    const causes = err.errors.map(e => (e instanceof Error ? e.message : String(e))).join('; ');
    return `${err.message}: ${causes}`;
  }
  if (err instanceof Error) return `${err.name}: ${err.message}`;
  return String(err);
}
