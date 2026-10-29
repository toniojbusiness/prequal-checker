import { msg } from "../shared/i18n";
import { CONFIG } from "./config";

/**
 * The phone app's routes on the backend (docs/api-contract.md, "The phone app's routes"), called
 * with the phone's access token: the pairing offer and the phone's answer to it, its pair and a
 * ticket to the relay, a message to its computer, and the pair undone. Errors carry the backend's
 * code and words.
 */

export class PhoneApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

export async function call<T>(method: "GET" | "POST" | "DELETE", path: string, token: string, body?: unknown): Promise<T> {
  let answer: Response;
  try {
    answer = await fetch(`${CONFIG.apiUrl}${path}`, {
      method,
      headers: { authorization: `Bearer ${token}`, ...(body === undefined ? {} : { "content-type": "application/json" }) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      signal: AbortSignal.timeout(15_000),
      cache: "no-store",
    });
  } catch {
    throw new PhoneApiError(0, "network", msg("OneProfile's servers couldn't be reached. Check your phone's connection."));
  }
  const text = await answer.text();
  let json: Record<string, unknown> = {};
  try {
    json = text ? (JSON.parse(text) as Record<string, unknown>) : {};
  } catch {
    // Not JSON: API Gateway's own answer, a 401 say.
  }
  if (!answer.ok) {
    const code = typeof json.error === "string" ? json.error : answer.status === 401 ? "unauthorized" : `http_${answer.status}`;
    const message = typeof json.message === "string" ? json.message : msg("OneProfile's servers answered {status}.", { status: String(answer.status) });
    throw new PhoneApiError(answer.status, code, message);
  }
  return json as T;
}
