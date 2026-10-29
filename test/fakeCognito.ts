// A stand-in for Cognito's user pool API and the backend's GET /me and POST /terms, on a loopback
// port, for authService.test.ts, and for the real app in signinGate.e2e.ts: the few other routes
// a signed-in app asks for as it opens (GET /health, the device's registration and list, the
// session's lease) answer as the backend would for a computer that is the account's; and POST
// /account/email, the email changed by the code it "emails" (kept in `emailed`). The backup
// routes (backup.e2e.ts) keep each account's versions in memory, behind links to this server that
// hold an upload to its size, its SHA-256 and the version it replaces, as S3 does. Its SRP is
// the server's side for real: it keeps only verifiers, and checks every password and device proof
// it is sent, so a wrong proof fails as Cognito's would.
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { claimSignature, derivedKey, fromHex, g, k, mod, modPow, passwordHash, scrambler } from "../src/shared/srp";
import { TERMS } from "../src/main/api/terms";
import { olderThan } from "../src/main/api/updateGate";
import { passwordProblem } from "../src/shared/password";

export const POOL_ID = "us-east-1_TestPool1";
const POOL = "TestPool1";
export const RESET_CODE = "111111";
export const MFA_CODE = "654321";
export const TERMS_VERSION = TERMS.version;

interface Verifier {
  salt: string;
  verifier: bigint;
}

interface User {
  username: string;
  email: string;
  password: Verifier;
  status: "UNCONFIRMED" | "CONFIRMED" | "FORCE_CHANGE_PASSWORD";
  mfa: boolean;
  devices: Map<string, { groupKey: string; secret?: Verifier }>;
  termsAccepted: string | null;
  /** GET /me's `account`, once the terms are accepted: a trial, unless a test says otherwise. */
  account?: Record<string, unknown>;
  /** GET /me's `profiles.max`: 2, Pro's and a tester's, unless a test says otherwise (null: any number). */
  maxProfiles?: number | null;
  /** The account's backup, every version, oldest first: what the bucket would hold. */
  backups: Array<{ versionId: string; etag: string; bytes: Buffer; updatedAt: string }>;
}

/** When the stand-in's trial started: a few minutes before it was made. */
const TRIAL_STARTED = Date.now() - 400_000;

/** GET /me's `account` for a trial just started, as the backend answers it: its 30 sign-ups, none taken. */
export const TRIAL_ACCOUNT = {
  state: "TRIAL",
  plan: "pro",
  access: { allowed: true, reason: "trial" },
  trial: { plan: "pro", startedAt: new Date(TRIAL_STARTED).toISOString(), signups: 30, signupsUsed: 0, signupsLeft: 30 },
  subscription: null,
  role: null,
  tester: null,
};

/** GET /me's `account` for a tester whose grant runs (Pro's limits, never billed). */
export const TESTER_ACCOUNT = { ...TRIAL_ACCOUNT, state: "TESTER", access: { allowed: true, reason: "tester" }, trial: null, role: "tester", tester: { endsAt: null } };

/** GET /me's `account` on OneProfile Run, paid for. */
export const RUN_ACCOUNT = { ...TRIAL_ACCOUNT, state: "ACTIVE", plan: "run", access: { allowed: true, reason: "subscription_active" }, trial: null, subscription: { status: "active", plan: "run", currentPeriodEnd: null, cancelAtPeriodEnd: false, graceEndsAt: null } };

/** GET /me's `account` for the owner's: unrestricted, never billed. */
export const OWNER_ACCOUNT = { ...TRIAL_ACCOUNT, state: "OWNER", plan: null, access: { allowed: true, reason: "owner" }, trial: null, role: "owner" };

/** A sign-in under way: the server's secret b, its B, and what it waits for next. */
interface Pending {
  username: string;
  step: "PASSWORD_VERIFIER" | "NEW_PASSWORD_REQUIRED" | "SOFTWARE_TOKEN_MFA" | "DEVICE_SRP_AUTH" | "DEVICE_PASSWORD_VERIFIER";
  b?: bigint;
  B?: bigint;
  A?: bigint;
  secretBlock?: string;
  deviceKey?: string;
}

const verifierOf = (pool: string, user: string, password: string): Verifier => {
  const salt = randomBytes(16).toString("hex");
  return { salt, verifier: modPow(g, passwordHash(pool, user, password, salt)) };
};

const jwt = (claims: Record<string, unknown>) => `e30.${Buffer.from(JSON.stringify(claims)).toString("base64url")}.sig`;
const mask = (email: string) => `${email[0]}***@${email.split("@")[1]?.[0]}***`;

class Refused extends Error {
  constructor(
    readonly type: string,
    message: string,
  ) {
    super(message);
  }
}

export class FakeCognito {
  readonly users = new Map<string, User>();
  /** Every call, by its operation, with what it was sent: for what a test says reached Cognito. */
  readonly calls: Array<{ operation: string; body: Record<string, unknown> }> = [];
  /** Every API request: "GET /me", "POST /terms {...}". */
  readonly apiCalls: string[] = [];
  /**
   * The environment's minimum app version, as the backend's (backend/src/lib/http.ts): GET /health
   * says it, and every other API route refuses an older app with 426 update_required. Null for none.
   */
  minimumVersion: string | null = null;
  /** The problem reports sent (POST /reports, POST /reports/signed-out): each one's route, the account it came with (null signed out) and its body. */
  readonly reports: Array<{ route: string; user: string | null; body: Record<string, unknown> }> = [];
  /** While set, the backup routes and the bucket answer 503, as an outage would: a computer's changes wait. */
  backupDown = false;
  /** Answers the next call with this error (by Cognito's exception name), once. */
  failNext: { type: string; message: string } | null = null;
  /** Where DELETE /account answers this status and code once, as the backend would refuse it. */
  deleteFails: { status: number; error: string } | null = null;
  /** The codes POST /account/email emailed, to the new address each was for. */
  readonly emailed: Array<{ to: string; code: string }> = [];
  /** The emails the Stripe customers were set to (POST /account/email), in turn. */
  readonly billingEmails: string[] = [];
  /** While set, Stripe doesn't answer POST /account/email: its billing is "pending". */
  billingDown = false;
  /** How recently a sign-in must have proved the password for POST /account/email {email}: the backend's 5 minutes. */
  recentSignInMs = 5 * 60_000;
  /** Each user's email pending its code (keepOriginal), by user name. */
  private readonly pendingEmails = new Map<string, { email: string; code: string }>();
  /** When each access token's sign-in proved the password (its auth_time), ms. */
  private readonly authTimes = new Map<string, number>();
  private readonly pending = new Map<string, Pending>();
  private readonly refreshTokens = new Map<string, { username: string; deviceKey: string | undefined; revoked: boolean; authTime: number }>();
  private readonly accessTokens = new Map<string, string>();
  /** Upload links handed out, by their token: whose, and what the upload must be. */
  private readonly uploads = new Map<string, { user: User; size: number; sha256: string; ifMatch: string | null }>();
  private versionsMade = 0;
  private server!: Server;
  url = "";

  async start(): Promise<void> {
    this.server = createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on("data", (chunk: Buffer) => chunks.push(chunk));
      req.on("end", () => (req.url?.startsWith("/bucket/") ? this.bucket(req, res, Buffer.concat(chunks)) : this.answer(req, res, Buffer.concat(chunks).toString())));
    });
    await new Promise<void>((resolve) => this.server.listen(0, "127.0.0.1", resolve));
    this.url = `http://127.0.0.1:${(this.server.address() as AddressInfo).port}`;
  }

  async stop(): Promise<void> {
    this.server.closeAllConnections();
    await new Promise<void>((resolve) => this.server.close(() => resolve()));
  }

  /** An account an administrator made, in FORCE_CHANGE_PASSWORD until its first sign-in; or one confirmed, with `mfa` for an authenticator. */
  addUser(email: string, password: string, options: { status?: User["status"]; mfa?: boolean } = {}): User {
    const username = randomUUID();
    const user: User = { username, email, password: verifierOf(POOL, username, password), status: options.status ?? "CONFIRMED", mfa: options.mfa ?? false, devices: new Map(), termsAccepted: null, backups: [] };
    this.users.set(email, user);
    return user;
  }

  /** As AdminForgetDevice: the device, and every refresh token bound to it, are gone. */
  forgetDevices(email: string): void {
    const user = this.users.get(email);
    for (const key of user?.devices.keys() ?? []) for (const token of this.refreshTokens.values()) if (token.deviceKey === key) token.revoked = true;
    user?.devices.clear();
  }

  revokeAll(): void {
    for (const token of this.refreshTokens.values()) token.revoked = true;
  }

  operations(): string[] {
    return this.calls.map((c) => (c.operation === "InitiateAuth" ? `InitiateAuth ${String(c.body.AuthFlow)}` : c.operation === "RespondToAuthChallenge" ? `Respond ${String(c.body.ChallengeName)}` : c.operation));
  }

  private answer(req: IncomingMessage, res: ServerResponse, text: string): void {
    const send = (status: number, value: unknown) => res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(value));
    if (!req.headers["x-amz-target"]) return this.api(req, text, send);
    const operation = String(req.headers["x-amz-target"] ?? "").replace("AWSCognitoIdentityProviderService.", "");
    const body = JSON.parse(text || "{}") as Record<string, unknown>;
    this.calls.push({ operation, body });
    try {
      if (this.failNext) {
        const { type, message } = this.failNext;
        this.failNext = null;
        throw new Refused(type, message);
      }
      send(200, this.operation(operation, body));
    } catch (err) {
      if (!(err instanceof Refused)) throw err;
      send(400, { __type: err.type, message: err.message });
    }
  }

  private api(req: IncomingMessage, text: string, send: (status: number, value: unknown) => void): void {
    this.apiCalls.push(`${req.method} ${req.url}${text ? ` ${text}` : ""}`);
    if (req.url === "/health") return send(200, { status: "ok", environment: "dev", version: "test", minimumAppVersion: this.minimumVersion });
    if (req.method === "POST" && req.url === "/reports/signed-out") {
      this.reports.push({ route: "POST /reports/signed-out", user: null, body: JSON.parse(text) as Record<string, unknown> });
      return send(201, { report: { reportId: `0f000000-0000-4000-8000-${String(this.reports.length).padStart(12, "0")}`, at: "2026-10-17T21:46:00Z" } });
    }
    // The problem reports answer any version, as the backend's do.
    const minimum = this.minimumVersion;
    if (minimum && req.url !== "/reports" && olderThan(String(req.headers["x-app-version"] ?? ""), minimum)) return send(426, { error: "update_required", minimumVersion: minimum, message: `This version of OneProfile is out of date: update to ${minimum} or later to keep using it` });
    const username = this.accessTokens.get(String(req.headers.authorization ?? "").replace(/^Bearer /, ""));
    const user = [...this.users.values()].find((u) => u.username === username);
    if (!user) return send(401, { message: "Unauthorized" });
    if (req.url === "/terms") {
      const { version } = JSON.parse(text) as { version?: string };
      if (version !== TERMS_VERSION) return send(400, { error: "terms_version_unknown" });
      user.termsAccepted = version;
      return send(200, { terms: { current: TERMS_VERSION, accepted: version, acceptedAt: "2026-10-14T01:30:00Z" } });
    }
    if (req.url === "/me") {
      const accepted = user.termsAccepted === TERMS_VERSION;
      const account = accepted ? (user.account ?? TRIAL_ACCOUNT) : { ...TRIAL_ACCOUNT, state: "TRIAL", access: { allowed: false, reason: "terms_required" }, trial: null };
      return send(200, { userId: user.username, terms: { current: TERMS_VERSION, accepted: user.termsAccepted }, account, device: { status: "ACTIVE", swapsLeft: 2 }, profiles: { used: 0, max: user.maxProfiles === undefined ? 2 : user.maxProfiles, salt: "test-salt" } });
    }
    if (req.method === "POST" && req.url === "/reports") {
      this.reports.push({ route: "POST /reports", user: user.username, body: JSON.parse(text) as Record<string, unknown> });
      return send(201, { report: { reportId: `0e000000-0000-4000-8000-${String(this.reports.length).padStart(12, "0")}`, at: "2026-10-17T21:46:00Z" } });
    }
    const installationId = String(req.headers["x-installation-id"] ?? "");
    const device = { installationId, status: "ACTIVE", label: "Test Mac", platform: "darwin", current: true, lastSeenAt: "2026-10-14T01:30:00Z" };
    if (req.method === "POST" && req.url === "/devices/register") return send(200, { device });
    if (req.method === "GET" && req.url === "/devices") return send(200, { devices: [device], limits: { maxDevices: 2, used: 1, swapsPer30Days: 2, swapsLeft: 2, nextSwapAt: null } });
    if (req.method === "POST" && req.url === "/sessions/lease") return send(200, { session: { sessionId: `session-${user.username}`, leaseUntil: "2099-01-01T00:00:00Z", renewEverySeconds: 120 } });
    if (req.method === "DELETE" && req.url === "/sessions/lease") return send(204, {});
    if (req.method === "GET" && req.url === "/account/data") return send(200, { userId: user.username, signIn: { email: user.email } });
    if (req.method === "POST" && req.url === "/account/email") return this.changeEmail(user, String(req.headers.authorization ?? "").replace(/^Bearer /, ""), JSON.parse(text || "{}") as Record<string, unknown>, send);
    if (req.method === "DELETE" && req.url === "/account") {
      if (this.deleteFails) {
        const { status, error } = this.deleteFails;
        this.deleteFails = null;
        return send(status, { error });
      }
      this.users.delete(user.email);
      return send(200, { deleted: true });
    }
    if (req.url === "/backup" || req.url?.startsWith("/backup/")) return this.backup(req, text, user, send);
    send(404, { error: "not_found", message: `The stand-in doesn't answer ${req.method} ${req.url}` });
  }

  /** POST /account/email as the backend answers it (backend/src/lib/accountEmail.ts): a code "emailed" to the new address, then entered. */
  private changeEmail(user: User, token: string, body: Record<string, unknown>, send: (status: number, value: unknown) => void): void {
    const billed = () => {
      if (this.billingDown) return "pending";
      this.billingEmails.push(user.email);
      return "updated";
    };
    if (typeof body.email === "string") {
      if (Date.now() - (this.authTimes.get(token) ?? 0) > this.recentSignInMs) return send(403, { error: "recent_sign_in_required", maxAgeMinutes: 5 });
      const email = body.email;
      if (email === user.email) return send(409, { error: "email_unchanged" });
      if (this.users.has(email)) return send(409, { error: "email_taken" });
      const code = String(100000 + this.emailed.length + 1);
      this.pendingEmails.set(user.username, { email, code });
      this.emailed.push({ to: email, code });
      return send(200, { sentTo: mask(email) });
    }
    if (typeof body.code === "string") {
      const waiting = this.pendingEmails.get(user.username);
      if (!waiting || waiting.code !== body.code) return send(400, { error: "code_mismatch" });
      if (this.users.has(waiting.email)) return send(409, { error: "email_taken" });
      this.pendingEmails.delete(user.username);
      this.users.delete(user.email);
      user.email = waiting.email;
      this.users.set(user.email, user);
      return send(200, { email: user.email, billing: billed() });
    }
    send(200, { email: user.email, billing: billed() });
  }

  /** The backup routes (docs/api-contract.md), the account's versions kept in `user.backups`. */
  private backup(req: IncomingMessage, text: string, user: User, send: (status: number, value: unknown) => void): void {
    const MAX = 32 * 1024 * 1024;
    if (this.backupDown) return send(503, { message: "Service Unavailable" });
    const linked = (v: User["backups"][number]) => ({ versionId: v.versionId, etag: v.etag, size: v.bytes.length, updatedAt: v.updatedAt, latest: v === user.backups.at(-1), url: `${this.url}/bucket/${user.username}/${v.versionId}`, expiresAt: "2099-01-01T00:00:00Z" });
    if (req.method === "GET" && req.url === "/backup") return send(200, { backup: user.backups.length ? linked(user.backups.at(-1)!) : null, maxBytes: MAX });
    if (req.method === "GET" && req.url === "/backup/versions") return send(200, { versions: [...user.backups].reverse().map((v) => ({ versionId: v.versionId, etag: v.etag, size: v.bytes.length, updatedAt: v.updatedAt, latest: v === user.backups.at(-1) })), maxBytes: MAX });
    const one = /^\/backup\/versions\/([^/]+)$/.exec(req.url ?? "");
    if (req.method === "GET" && one) {
      const found = user.backups.find((v) => v.versionId === decodeURIComponent(one[1]!));
      return found ? send(200, { backup: linked(found) }) : send(404, { error: "backup_version_not_found" });
    }
    if (req.method === "POST" && req.url === "/backup/upload") {
      const { size, sha256, ifMatch } = JSON.parse(text || "{}") as { size?: number; sha256?: string; ifMatch?: string | null };
      if (typeof size !== "number" || typeof sha256 !== "string" || ifMatch === undefined) return send(400, { error: "bad_request" });
      if (size > MAX) return send(413, { error: "backup_too_large", maxBytes: MAX });
      const token = randomUUID();
      this.uploads.set(token, { user, size, sha256, ifMatch });
      return send(200, { upload: { url: `${this.url}/bucket/upload/${token}`, method: "PUT", headers: { "content-length": String(size), "x-amz-checksum-sha256": sha256, ...(ifMatch ? { "if-match": ifMatch } : { "if-none-match": "*" }) }, expiresAt: "2099-01-01T00:00:00Z" } });
    }
    if (req.method === "DELETE" && req.url === "/backup") {
      const deleted = user.backups.length;
      user.backups = [];
      return send(200, { deleted });
    }
    send(404, { error: "not_found" });
  }

  /** The bucket's links: an upload held to what its link says (412 where it doesn't replace the newest), and a version's download. */
  private bucket(req: IncomingMessage, res: ServerResponse, body: Buffer): void {
    if (this.backupDown) return void res.writeHead(503).end();
    const upload = /^\/bucket\/upload\/([^/]+)$/.exec(req.url ?? "");
    if (req.method === "PUT" && upload) {
      const asked = this.uploads.get(upload[1]!);
      if (!asked) return void res.writeHead(403).end();
      const { user } = asked;
      const newest = user.backups.at(-1);
      const condition = req.headers["if-match"] ?? (req.headers["if-none-match"] === "*" ? null : undefined);
      if (condition === undefined || condition !== asked.ifMatch || body.length !== asked.size || req.headers["x-amz-checksum-sha256"] !== asked.sha256) return void res.writeHead(403).end();
      // S3 checks the signed checksum against the bytes: 400 BadDigest for others.
      if (createHash("sha256").update(body).digest("base64") !== asked.sha256) return void res.writeHead(400).end();
      if ((asked.ifMatch ?? null) !== (newest?.etag ?? null)) return void res.writeHead(412).end();
      this.uploads.delete(upload[1]!);
      const version = { versionId: `v${++this.versionsMade}`, etag: `"${createHash("md5").update(body).digest("hex")}"`, bytes: body, updatedAt: new Date().toISOString() };
      user.backups.push(version);
      return void res.writeHead(200, { etag: version.etag, "x-amz-version-id": version.versionId }).end();
    }
    const download = /^\/bucket\/([^/]+)\/([^/]+)$/.exec(req.url ?? "");
    const owner = download && [...this.users.values()].find((u) => u.username === download[1]);
    const found = owner?.backups.find((v) => v.versionId === download![2]);
    if (req.method === "GET" && found) return void res.writeHead(200, { "content-type": "application/octet-stream" }).end(found.bytes);
    res.writeHead(404).end();
  }

  private operation(operation: string, body: Record<string, unknown>): unknown {
    const email = String(body.Username ?? "");
    switch (operation) {
      case "SignUp": {
        if (this.users.has(email)) throw new Refused("UsernameExistsException", "An account with the given email already exists.");
        if (passwordProblem(String(body.Password))) throw new Refused("InvalidPasswordException", "Password did not conform with policy");
        // The pre sign-up trigger (backend/src/handlers/preSignUp.ts): a domain that takes no email is refused, as its message says; any other is confirmed at once.
        if (email.endsWith("@nomail.example")) throw new Refused("UserLambdaValidationException", "PreSignUp failed with error [email_no_mail] That email's domain doesn't take email..");
        const user = this.addUser(email, String(body.Password));
        return { UserConfirmed: true, UserSub: user.username };
      }
      case "ForgotPassword":
        return { CodeDeliveryDetails: { Destination: mask(email), DeliveryMedium: "EMAIL" } };
      case "ConfirmForgotPassword": {
        const user = this.users.get(email);
        if (!user || body.ConfirmationCode !== RESET_CODE) throw new Refused("CodeMismatchException", "Invalid verification code provided, please try again.");
        user.password = verifierOf(POOL, user.username, String(body.Password));
        return {};
      }
      case "InitiateAuth":
        return body.AuthFlow === "REFRESH_TOKEN_AUTH" ? this.refresh(body.AuthParameters as Record<string, string>) : this.initiate(body.AuthParameters as Record<string, string>);
      case "RespondToAuthChallenge":
        return this.respond(String(body.ChallengeName), body.ChallengeResponses as Record<string, string>, String(body.Session ?? ""));
      case "ConfirmDevice": {
        const user = this.userOfAccess(String(body.AccessToken));
        const device = user.devices.get(String(body.DeviceKey));
        if (!device) throw new Refused("ResourceNotFoundException", "Device does not exist.");
        const config = body.DeviceSecretVerifierConfig as { Salt: string; PasswordVerifier: string };
        device.secret = { salt: Buffer.from(config.Salt, "base64").toString("hex"), verifier: fromHex(Buffer.from(config.PasswordVerifier, "base64").toString("hex")) };
        return { UserConfirmationNecessary: false };
      }
      case "RevokeToken": {
        const token = this.refreshTokens.get(String(body.Token));
        if (token) token.revoked = true;
        return {};
      }
      default:
        throw new Refused("InvalidParameterException", `The stand-in doesn't do ${operation}`);
    }
  }

  private userOfAccess(token: string): User {
    const username = this.accessTokens.get(token);
    const user = [...this.users.values()].find((u) => u.username === username);
    if (!user) throw new Refused("NotAuthorizedException", "Invalid Access Token");
    return user;
  }

  private session(pending: Pending): string {
    const id = randomBytes(12).toString("hex");
    this.pending.set(id, pending);
    return id;
  }

  /** B = k·v + g^b for `secret`, and the challenge that sends it. */
  private srpChallenge(name: "PASSWORD_VERIFIER" | "DEVICE_PASSWORD_VERIFIER", user: User, secret: Verifier, A: bigint, deviceKey?: string) {
    const b = fromHex(randomBytes(128).toString("hex"));
    const B = mod(k * secret.verifier + modPow(g, b));
    const secretBlock = randomBytes(48).toString("base64");
    const session = this.session({ username: user.username, step: name, b, B, A, secretBlock, ...(deviceKey ? { deviceKey } : {}) });
    return { ChallengeName: name, Session: session, ChallengeParameters: { SALT: secret.salt, SRP_B: B.toString(16), SECRET_BLOCK: secretBlock, USER_ID_FOR_SRP: user.username, USERNAME: user.username } };
  }

  private initiate(params: Record<string, string>) {
    const user = this.users.get(params.USERNAME ?? "");
    if (!user) throw new Refused("NotAuthorizedException", "Incorrect username or password.");
    if (params.DEVICE_KEY && !user.devices.get(params.DEVICE_KEY)?.secret) throw new Refused("ResourceNotFoundException", "Device does not exist.");
    return this.srpChallenge("PASSWORD_VERIFIER", user, user.password, fromHex(params.SRP_A ?? "0"));
  }

  /** Whether `responses`' claim is the one `pending`'s key signs, for `pool` and `user`. */
  private claimed(pending: Pending, secret: Verifier, pool: string, user: string, responses: Record<string, string>): boolean {
    const { A = 0n, B = 0n, b = 0n, secretBlock = "" } = pending;
    if (!/^[A-Z][a-z]{2} [A-Z][a-z]{2} \d{1,2} \d{2}:\d{2}:\d{2} UTC \d{4}$/.test(responses.TIMESTAMP ?? "")) return false;
    const u = scrambler(A, B);
    const key = derivedKey(modPow(A * modPow(secret.verifier, u), b), u);
    return responses.PASSWORD_CLAIM_SECRET_BLOCK === secretBlock && responses.PASSWORD_CLAIM_SIGNATURE === claimSignature(key, pool, user, secretBlock, responses.TIMESTAMP ?? "");
  }

  private respond(name: string, responses: Record<string, string>, sessionId: string) {
    const pending = this.pending.get(sessionId);
    this.pending.delete(sessionId);
    if (!pending || pending.step !== name) throw new Refused("NotAuthorizedException", "Invalid session for the user, session is expired.");
    const user = [...this.users.values()].find((u) => u.username === pending.username)!;
    if (responses.USERNAME !== user.username) throw new Refused("NotAuthorizedException", "Incorrect username or password.");
    const deviceKey = responses.DEVICE_KEY;
    const remembered = deviceKey ? user.devices.get(deviceKey) : undefined;
    switch (name) {
      case "PASSWORD_VERIFIER":
        if (!this.claimed(pending, user.password, POOL, user.username, responses)) throw new Refused("NotAuthorizedException", "Incorrect username or password.");
        if (user.status === "UNCONFIRMED") throw new Refused("UserNotConfirmedException", "User is not confirmed.");
        if (user.status === "FORCE_CHANGE_PASSWORD") return { ChallengeName: "NEW_PASSWORD_REQUIRED", Session: this.session({ username: user.username, step: "NEW_PASSWORD_REQUIRED" }), ChallengeParameters: { USER_ID_FOR_SRP: user.username, requiredAttributes: "[]", userAttributes: "{}" } };
        if (remembered?.secret) return { ChallengeName: "DEVICE_SRP_AUTH", Session: this.session({ username: user.username, step: "DEVICE_SRP_AUTH", deviceKey }), ChallengeParameters: {} };
        if (user.mfa) return { ChallengeName: "SOFTWARE_TOKEN_MFA", Session: this.session({ username: user.username, step: "SOFTWARE_TOKEN_MFA" }), ChallengeParameters: {} };
        return this.tokens(user, undefined);
      case "NEW_PASSWORD_REQUIRED":
        if (passwordProblem(responses.NEW_PASSWORD ?? "")) throw new Refused("InvalidPasswordException", "Password does not conform to policy");
        user.password = verifierOf(POOL, user.username, responses.NEW_PASSWORD ?? "");
        user.status = "CONFIRMED";
        return this.tokens(user, undefined);
      case "SOFTWARE_TOKEN_MFA":
        if (responses.SOFTWARE_TOKEN_MFA_CODE !== MFA_CODE) throw new Refused("CodeMismatchException", "Invalid code received for user");
        return this.tokens(user, undefined);
      case "DEVICE_SRP_AUTH": {
        const device = user.devices.get(responses.DEVICE_KEY ?? "");
        if (!device?.secret || responses.DEVICE_KEY !== pending.deviceKey) throw new Refused("ResourceNotFoundException", "Device does not exist.");
        return this.srpChallenge("DEVICE_PASSWORD_VERIFIER", user, device.secret, fromHex(responses.SRP_A ?? "0"), responses.DEVICE_KEY);
      }
      case "DEVICE_PASSWORD_VERIFIER": {
        const device = user.devices.get(pending.deviceKey ?? "");
        if (!device?.secret || !this.claimed(pending, device.secret, device.groupKey, pending.deviceKey ?? "", responses)) throw new Refused("NotAuthorizedException", "Incorrect username or password.");
        return this.tokens(user, pending.deviceKey);
      }
      default:
        throw new Refused("InvalidParameterException", `The stand-in doesn't take ${name}`);
    }
  }

  /** A sign-in's tokens: for a remembered device, its refresh token bound to it; otherwise a new device. */
  private tokens(user: User, deviceKey: string | undefined) {
    const access = jwt({ sub: user.username, token_use: "access", n: randomBytes(4).toString("hex") });
    this.accessTokens.set(access, user.username);
    this.authTimes.set(access, Date.now());
    let newDevice: { DeviceKey: string; DeviceGroupKey: string } | undefined;
    if (!deviceKey) {
      newDevice = { DeviceKey: `us-east-1_${randomUUID()}`, DeviceGroupKey: `-${randomBytes(6).toString("hex")}` };
      user.devices.set(newDevice.DeviceKey, { groupKey: newDevice.DeviceGroupKey });
    }
    const refresh = `refresh-${randomBytes(16).toString("hex")}`;
    this.refreshTokens.set(refresh, { username: user.username, deviceKey: deviceKey ?? newDevice?.DeviceKey, revoked: false, authTime: Date.now() });
    return { AuthenticationResult: { AccessToken: access, IdToken: jwt({ sub: user.username, email: user.email, token_use: "id" }), RefreshToken: refresh, ExpiresIn: 3600, TokenType: "Bearer", ...(newDevice ? { NewDeviceMetadata: newDevice } : {}) }, ChallengeParameters: {} };
  }

  private refresh(params: Record<string, string>) {
    const token = this.refreshTokens.get(params.REFRESH_TOKEN ?? "");
    if (!token || token.revoked) throw new Refused("NotAuthorizedException", "Refresh Token has been revoked");
    if (token.deviceKey && params.DEVICE_KEY !== token.deviceKey) throw new Refused("NotAuthorizedException", "Invalid Refresh Token");
    const access = jwt({ sub: token.username, token_use: "access", n: randomBytes(4).toString("hex") });
    this.accessTokens.set(access, token.username);
    this.authTimes.set(access, token.authTime);
    const user = [...this.users.values()].find((u) => u.username === token.username);
    if (!user) throw new Refused("NotAuthorizedException", "User does not exist.");
    return { AuthenticationResult: { AccessToken: access, IdToken: jwt({ sub: user.username, email: user.email, token_use: "id" }), ExpiresIn: 3600, TokenType: "Bearer" }, ChallengeParameters: {} };
  }
}
