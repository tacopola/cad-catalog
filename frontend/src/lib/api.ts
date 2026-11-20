// Error from the API: { error: { code, message, details? } }
export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    // Validation errors, one per bad field
    public readonly details: { path: string; message: string }[] = []
  ) {
    super(message);
  }
}

let unauthorized: () => void = () => {};
// Called when the session has ended (signed out elsewhere, password reset, deactivated)
export const onUnauthorized = (fn: () => void) => {
  unauthorized = fn;
};

// Small fetch wrapper. The session cookie is sent automatically, and the browser adds
// the Origin header the API's CSRF check wants
export async function api<T = void>(
  path: string,
  options: { method?: string; body?: unknown } = {}
): Promise<T> {
  const { method = "GET", body } = options;
  const res = await fetch(`/api${path}`, {
    method,
    credentials: "same-origin",
    headers: body !== undefined ? { "Content-Type": "application/json" } : undefined,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!res.ok) {
    const data = await res.json().catch(() => null);
    const err = data?.error;
    // A wrong password at sign-in is a 401 too, but not a lost session
    if (res.status === 401 && path !== "/auth/login" && path !== "/auth/change-password")
      unauthorized();
    throw new ApiError(
      res.status,
      err?.code ?? "error",
      err?.message ?? `Request failed (${res.status})`,
      err?.details
    );
  }
  if (res.status === 204) return undefined as T;
  return res.json() as Promise<T>;
}

export function errorMessage(err: unknown): string {
  if (err instanceof ApiError && err.details.length)
    return [...new Set(err.details.map((d) => d.message))].join(". ");
  return err instanceof Error ? err.message : "Something went wrong";
}

// Query string from an object, skipping empty values
export function qs(params: Record<string, string | number | boolean | undefined | null>) {
  const s = new URLSearchParams();
  for (const [k, v] of Object.entries(params))
    if (v !== undefined && v !== null && v !== "") s.set(k, String(v));
  const out = s.toString();
  return out ? `?${out}` : "";
}
