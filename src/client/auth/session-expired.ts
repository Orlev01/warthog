export const SESSION_EXPIRED_COPY = "Your session has ended. Sign in again to return here. Your action won't be submitted automatically.";

// A control-flow signal only: it never carries credentials, response bodies or URLs.
export class SessionExpiredError extends Error {
  constructor() {
    super(SESSION_EXPIRED_COPY);
    this.name = "SessionExpiredError";
  }
}

export async function isSessionExpiredResponse(response: Response | null): Promise<boolean> {
  if (response?.status !== 401) return false;
  try {
    const body = await response.clone().json() as { error?: unknown };
    // Step-up also uses 401 for a bad factor while the session is still valid.
    return body?.error !== "invalid_assertion" && body?.error !== "invalid_code";
  } catch {
    return true;
  }
}
