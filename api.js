// Only deliberately authored messages cross the MCP boundary on failures.
export class PublicError extends Error {}

const MAX_RESPONSE_BYTES = 2 * 1024 * 1024;

export function createApiClient(env) {
  const key = env.APPDRIFT_API_KEY?.trim();
  if (!key || /[\r\n]/.test(key)) {
    throw new PublicError("APPDRIFT_API_KEY is required. Create one at https://appdrift.co/dashboard/developers");
  }
  let base;
  try {
    base = new URL(env.APPDRIFT_API_BASE || "https://appdrift-backend-1fabfc95f592.herokuapp.com");
  } catch {
    throw new PublicError("APPDRIFT_API_BASE must be an absolute HTTPS URL.");
  }
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(base.hostname);
  if ((base.protocol !== "https:" && !(base.protocol === "http:" && local)) || base.username || base.password || base.search || base.hash) {
    throw new PublicError("APPDRIFT_API_BASE must use HTTPS without credentials, query or fragment. HTTP is allowed only for loopback development.");
  }
  const timeoutMs = Number(env.APPDRIFT_REQUEST_TIMEOUT_MS || 90000);
  if (!Number.isInteger(timeoutMs) || timeoutMs < 1000 || timeoutMs > 120000) {
    throw new PublicError("APPDRIFT_REQUEST_TIMEOUT_MS must be an integer from 1000 to 120000.");
  }
  const apiBase = base.href.replace(/\/+$/, "");
  return async (path, init = {}) => {
    const mutation = init.method === "POST";
    const uncertain = mutation ? " The action may have completed; check your token balance or draft before retrying." : " Try again later.";
    try {
      const response = await fetch(`${apiBase}${path}`, {
        ...init,
        redirect: "error",
        signal: AbortSignal.timeout(timeoutMs),
        headers: {
          Authorization: `Bearer ${key}`,
          Accept: "application/json",
          ...(init.body ? { "Content-Type": "application/json" } : {}),
        },
      });
      const reader = response.body?.getReader();
      const chunks = [];
      let size = 0;
      if (reader) {
        try {
          while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            size += value.length;
            if (size > MAX_RESPONSE_BYTES) {
              await reader.cancel();
              throw new PublicError(`The API response exceeded the 2 MB limit.${uncertain}`);
            }
            chunks.push(Buffer.from(value));
          }
        } finally {
          reader.releaseLock();
        }
      }
      let body;
      try {
        body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
      } catch {
        throw new PublicError(`The API returned an unreadable response (HTTP ${response.status}).${uncertain}`);
      }
      if (!response.ok) {
        const messages = {
          400: "The API rejected these arguments. Check the tool schema and supported fields.",
          401: "The API key is missing, invalid or revoked. Update APPDRIFT_API_KEY.",
          402: "The account does not have enough tokens for this action. Check account_status.",
          403: "This account does not have access to the requested action.",
          404: "The requested app or resource is unavailable to this account.",
          409: body?.error === "NO_DRAFT_VERSION" ? "Create an editable draft in AppDrift before applying fields." : "The action conflicts with the current resource state.",
          429: "The API rate limit was reached. Wait before retrying.",
        };
        throw new PublicError(messages[response.status] || `The API could not complete the request (HTTP ${response.status}).${uncertain}`);
      }
      if (body === null || typeof body !== "object") {
        throw new PublicError(`The API returned an unexpected response.${uncertain}`);
      }
      return Object.hasOwn(body, "data") ? body.data : body;
    } catch (error) {
      if (error instanceof PublicError) throw error;
      if (error?.name === "TimeoutError" || error?.name === "AbortError") {
        throw new PublicError(`The API request timed out.${uncertain}`);
      }
      throw new PublicError(`The API could not be reached securely.${uncertain}`);
    }
  };
}
