/**
 * The one way the app calls its backend's API (docs/aws-architecture.md): JSON over HTTPS, from
 * the main process only, with a time limit on every request, a few retries for the GETs that
 * failed on something passing, and errors that say what went wrong without a token, a URL's host
 * or a body in them. Nothing here logs. The renderer never calls it: it asks main over IPC.
 */

/**
 * How a request failed: the backend couldn't be reached ("network"), didn't answer in time
 * ("timeout"), the caller gave up ("aborted"), it answered an error status ("http"), or it
 * answered something that isn't JSON ("invalid-response").
 */
export type ApiErrorKind = "network" | "timeout" | "aborted" | "http" | "invalid-response";

/** A plain value an error's body answered with. */
export type Plain = string | number | boolean | null;
/** One of an error's fields: a plain value, or an object of them (`heldBy`, a session_in_use's computer). */
export type Detail = Plain | Readonly<Record<string, Plain>>;

export class ApiError extends Error {
  constructor(
    readonly kind: ApiErrorKind,
    message: string,
    /** The HTTP status, for "http" and "invalid-response". */
    readonly status?: number,
    /** The backend's own error code (`{"error":"not_found"}`), where it gave one. */
    readonly code?: string,
    /** How long a 429 or 503 asked to wait (Retry-After), ms. */
    readonly retryAfterMs?: number,
    /**
     * The other values the backend's error answered with, by name: what the refusal is about
     * (`attemptsLeft`, `maxDevices`, `nextSwapAt`, `retryAt`, `heldBy`), plain values or an object of
     * them. Its own fields, never a request's.
     */
    readonly details: Readonly<Record<string, Detail>> = {},
  ) {
    super(message);
    this.name = "ApiError";
  }
}

/** What the backend answered a request: its path, status, and the error code or the body, for an observer (Backend's sign-out of a removed device). */
export interface Answer {
  path: string;
  status: number;
  /** An error's code. */
  code?: string;
  /** An error's other values (ApiError.details). */
  details?: Readonly<Record<string, Detail>>;
  /** A success's body, parsed. */
  body?: unknown;
}

export interface ApiClientOptions {
  /** The API's base URL (config.ts). */
  baseUrl: string;
  /** The signed-in user's access token, sent as `Authorization: Bearer`; null while no one is signed in. */
  token?: () => Promise<string | null>;
  /** This installation's id, sent as `X-Installation-Id` with every signed-in request (docs/api-contract.md). */
  installationId?: () => string;
  /** This computer's machine key (machineKey.ts), sent as `X-Machine-Key` with every signed-in request; null where it can't be read. */
  machineKey?: () => Promise<string | null>;
  /** How long a request may take, ms (10 s by default). */
  timeoutMs?: number;
  /** How many times a GET is tried again (2 by default). Nothing else is: a POST or DELETE may have done its work. */
  retries?: number;
  /** The first retry's wait, ms, doubling with each (300 by default), plus up to as much again at random. */
  retryDelayMs?: number;
  /** Sent as the User-Agent, for the API's access log: the app and its version. */
  userAgent?: string;
  /**
   * The app's version (package.json's), sent as `X-App-Version` with every request: the backend
   * refuses one older than the environment's minimum with 426 update_required (docs/api-contract.md).
   */
  appVersion?: string;
  /** Told of each answer, as it comes, before the request resolves. */
  observe?: (answer: Answer) => void;
  /**
   * Takes the account's session for this installation, resolving to whether it holds it now: asked
   * when a route answers 403 session_required (the session ran out here, or this process never took
   * it), and the request is made once more if it does. A refused request did nothing, so even a POST
   * may be made again. Never for the session's own route.
   */
  retake?: () => Promise<boolean>;
  fetch?: typeof fetch;
}

export interface RequestOptions {
  signal?: AbortSignal;
  timeoutMs?: number;
  /** For a GET: how many times it is tried again, in place of the client's. */
  retries?: number;
  /** An access token of the request's own, in place of the sign-in's: a sign-in made just now to prove the password (DELETE /account). */
  token?: string;
}

/**
 * A conditional GET's answer (getIfChanged): the JSON, or nothing where the backend said the
 * caller's copy is current (304), with the headers either way.
 */
export type Conditional<T> = { notModified: false; body: T; headers: Headers } | { notModified: true; headers: Headers };

/** Statuses that say a moment's trouble: worth a GET's retry. */
const PASSING = new Set([429, 502, 503, 504]);

/** The longest Retry-After a retry waits for: a longer one fails the request. */
const MAX_RETRY_AFTER_MS = 5000;

export class ApiClient {
  constructor(private readonly options: ApiClientOptions) {}

  /** GET `path` (such as "/health"): its JSON, tried again where it failed on something passing. */
  async get<T>(path: string, request: RequestOptions = {}): Promise<T> {
    return ((await this.send<T>("GET", path, undefined, request, request.retries ?? this.options.retries ?? 2)) as { body: T }).body;
  }

  /**
   * GET `path` as `get` does, sending `If-None-Match: <etag>` where the caller has a copy (`etag`,
   * the ETag it came with): its JSON and headers, or `notModified` where the backend answered 304.
   */
  getIfChanged<T>(path: string, etag: string | null, request: RequestOptions = {}): Promise<Conditional<T>> {
    return this.send<T>("GET", path, undefined, request, request.retries ?? this.options.retries ?? 2, etag);
  }

  /** POST `body` as JSON to `path`: its JSON answer. Never tried again. */
  async post<T>(path: string, body: unknown, request: Omit<RequestOptions, "retries"> = {}): Promise<T> {
    return ((await this.send<T>("POST", path, body, request, 0)) as { body: T }).body;
  }

  /** DELETE `path`: its JSON answer, if any. Never tried again. */
  async delete<T>(path: string, request: Omit<RequestOptions, "retries"> = {}): Promise<T> {
    return ((await this.send<T>("DELETE", path, undefined, request, 0)) as { body: T }).body;
  }

  private async send<T>(method: string, path: string, body: unknown, request: RequestOptions, retries: number, etag: string | null = null): Promise<Conditional<T>> {
    if (!path.startsWith("/") || path.startsWith("//")) throw new Error(`An API path starts with a single /, not "${path}"`);
    try {
      return await this.tries<T>(method, path, body, request, retries, etag);
    } catch (err) {
      const retake = this.options.retake;
      if (!(err instanceof ApiError && err.code === "session_required" && retake && !path.startsWith("/sessions/"))) throw err;
      if (!(await retake())) throw err;
      return this.tries<T>(method, path, body, request, retries, etag);
    }
  }

  private async tries<T>(method: string, path: string, body: unknown, request: RequestOptions, retries: number, etag: string | null): Promise<Conditional<T>> {
    const url = `${this.options.baseUrl.replace(/\/+$/, "")}${path}`;
    const base = this.options.retryDelayMs ?? 300;
    for (let attempt = 0; ; attempt++) {
      try {
        return await this.once<T>(method, path, url, body, request, etag);
      } catch (err) {
        if (!(err instanceof ApiError) || attempt >= retries || !passing(err)) throw err;
        if ((err.retryAfterMs ?? 0) > MAX_RETRY_AFTER_MS) throw err;
        await pause(err.retryAfterMs ?? base * 2 ** attempt + Math.random() * base, request.signal, `${method} ${path}`);
      }
    }
  }

  private async once<T>(method: string, path: string, url: string, body: unknown, request: RequestOptions, etag: string | null): Promise<Conditional<T>> {
    const what = `${method} ${path}`;
    const timeoutMs = request.timeoutMs ?? this.options.timeoutMs ?? 10_000;
    const timeout = AbortSignal.timeout(timeoutMs);
    const signal = request.signal ? AbortSignal.any([request.signal, timeout]) : timeout;
    const failed = (err: unknown): ApiError => {
      if (request.signal?.aborted) return new ApiError("aborted", `${what} was cancelled`);
      if (timeout.aborted) return new ApiError("timeout", `${what} had no answer in ${timeoutMs / 1000} s`);
      return new ApiError("network", `${what} couldn't reach the backend (${reason(err)})`);
    };
    const headers: Record<string, string> = { accept: "application/json" };
    if (this.options.userAgent) headers["user-agent"] = this.options.userAgent;
    if (this.options.appVersion) headers["x-app-version"] = this.options.appVersion;
    const token = request.token ?? (await this.options.token?.());
    if (token) {
      headers.authorization = `Bearer ${token}`;
      const installation = this.options.installationId?.();
      if (installation) headers["x-installation-id"] = installation;
      const machine = await this.options.machineKey?.();
      if (machine) headers["x-machine-key"] = machine;
    }
    if (body !== undefined) headers["content-type"] = "application/json";
    if (etag) headers["if-none-match"] = etag;

    let response: Response;
    let text: string;
    try {
      // A redirect is refused rather than followed: the API never sends one, and following it would take the request elsewhere.
      response = await (this.options.fetch ?? fetch)(url, { method, headers, signal, redirect: "error", ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
      text = await response.text();
    } catch (err) {
      throw failed(err);
    }
    if (etag && response.status === 304) {
      this.options.observe?.({ path, status: 304 });
      return { notModified: true, headers: response.headers };
    }
    if (!response.ok) {
      const { code, details } = errorOf(text);
      this.options.observe?.({ path, status: response.status, ...(code ? { code, details } : {}) });
      throw new ApiError("http", `${what} answered ${response.status}${code ? ` (${code})` : ""}`, response.status, code, retryAfter(response.headers.get("retry-after")), details);
    }
    let parsed: T;
    try {
      parsed = text ? (JSON.parse(text) as T) : (undefined as T);
    } catch {
      throw new ApiError("invalid-response", `${what} answered ${response.status} with something that isn't JSON`, response.status);
    }
    this.options.observe?.({ path, status: response.status, body: parsed });
    return { notModified: false, body: parsed, headers: response.headers };
  }
}

function passing(err: ApiError): boolean {
  return err.kind === "network" || err.kind === "timeout" || (err.kind === "http" && PASSING.has(err.status ?? 0));
}

/** Why fetch failed, in a word where Node gives one (ECONNREFUSED, ENOTFOUND): never the URL. */
function reason(err: unknown): string {
  const cause = (err as { cause?: { code?: unknown } } | null)?.cause;
  if (typeof cause?.code === "string") return cause.code;
  return err instanceof Error && err.name !== "TypeError" ? err.name : "no connection";
}

/**
 * The backend's error code in an error's body (`{"error":"access_token_required"}`), if it is one,
 * and its other values (not its `message`): plain ones, and objects of plain ones, kept to those.
 */
function errorOf(text: string): { code: string | undefined; details: Record<string, Detail> } {
  const plain = (value: unknown): value is Plain => value === null || ["string", "number", "boolean"].includes(typeof value);
  try {
    const { error, message: _, ...rest } = JSON.parse(text) as Record<string, unknown>;
    const code = typeof error === "string" && /^[a-z0-9_]{1,64}$/.test(error) ? error : undefined;
    const details = Object.fromEntries(
      Object.entries(rest).flatMap(([name, value]): Array<[string, Detail]> => {
        if (plain(value)) return [[name, value]];
        if (value && typeof value === "object" && !Array.isArray(value)) return [[name, Object.fromEntries(Object.entries(value).filter((entry): entry is [string, Plain] => plain(entry[1])))]];
        return [];
      }),
    );
    return { code, details: code ? details : {} };
  } catch {
    return { code: undefined, details: {} };
  }
}

/** A Retry-After header's seconds, ms. */
function retryAfter(value: string | null): number | undefined {
  if (value === null || !/^\d+$/.test(value.trim())) return undefined;
  return Number(value) * 1000;
}

/** Waits `ms`, or until `signal` aborts. */
function pause(ms: number, signal: AbortSignal | undefined, what: string): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(new ApiError("aborted", `${what} was cancelled`));
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", stop);
      resolve();
    }, ms);
    const stop = () => {
      clearTimeout(timer);
      reject(new ApiError("aborted", `${what} was cancelled`));
    };
    signal?.addEventListener("abort", stop, { once: true });
  });
}
