// Errors we expect. The error middleware sends them as
// { error: { code, message, details? } } with this status. Anything else becomes a 500
export class AppError extends Error {
  constructor(
    public readonly statusCode: number,
    public readonly code: string,
    message: string,
    public readonly details?: unknown
  ) {
    super(message);
    this.name = new.target.name;
  }
}

export const badRequest = (message: string, code = "bad_request", details?: unknown) =>
  new AppError(400, code, message, details);
export const unauthorized = (message = "Please sign in.") =>
  new AppError(401, "unauthorized", message);
export const forbidden = (message = "You do not have permission to do this.") =>
  new AppError(403, "forbidden", message);
export const notFound = (message = "Not found.") => new AppError(404, "not_found", message);
export const conflict = (code: string, message: string) => new AppError(409, code, message);
export const tooMany = (message = "Too many attempts. Wait a minute and try again.") =>
  new AppError(429, "rate_limited", message);
