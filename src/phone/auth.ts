import { msg } from "../shared/i18n";
import { fromBase64Url, fromUtf8 } from "../shared/bytes";
import { type AuthAnswer, type AuthenticationResult, Cognito, CognitoError } from "../shared/cognito";
import { cognitoTimestamp, deviceSecret, SrpSession } from "../shared/srp";
import { CONFIG } from "./config";
import type { Kept } from "./storage";

/**
 * Signing the phone in to the OneProfile account (docs/aws-architecture.md, "The phone companion,
 * as built"), as the desktop app signs in (src/main/api/authService.ts): Cognito's user pool API,
 * SRP so the password is never sent, with the phone app's own client. The phone is remembered as a
 * device of the account (its own random secret, DEVICE_SRP_AUTH), so its next sign-in is the same
 * device, which its pair is bound to; an authenticator code is asked where the account has one.
 * The refresh token and the device's secret are kept encrypted (storage.ts); the access token in
 * memory alone. No account is made, and no password reset, here: the computer's app does those.
 */

/** The sign-in kept. */
interface SignIn {
  email: string;
  username: string;
  userId: string;
  refreshToken: string;
}

/** The phone as Cognito remembers it for an account. */
interface Device {
  username: string;
  key: string;
  groupKey: string;
  password: string;
}

/** A message for the user, from a step they took. */
export class SignInProblem extends Error {}

/** How long before an access token expires it is refreshed. */
const MARGIN_MS = 5 * 60_000;

/** The access token's subject: the account's user id. */
function subjectOf(token: string): string {
  const payload = JSON.parse(fromUtf8(fromBase64Url(token.split(".")[1] ?? ""))) as { sub?: unknown };
  if (typeof payload.sub !== "string") throw new SignInProblem(msg("The sign-in service's answer had no account in it."));
  return payload.sub;
}

/** A Cognito error in the user's words. */
function problemOf(err: unknown): Error {
  if (err instanceof SignInProblem) return err;
  if (!(err instanceof CognitoError)) return new SignInProblem(msg("Signing in didn't work: {problem}", { problem: err instanceof Error ? err.message : String(err) }));
  if (err.code === "network" || err.code === "timeout") return new SignInProblem(msg("The sign-in service couldn't be reached. Check your phone's connection and try again."));
  if (err.code === "CodeMismatchException") return new SignInProblem(msg("That code isn't right. Enter the 6-digit code your authenticator app shows now."));
  if (err.code === "ExpiredCodeException") return new SignInProblem(msg("That code expired. Enter the one your authenticator app shows now."));
  if (err.code === "PasswordResetRequiredException") return new SignInProblem(msg("Your password has to be changed. Reset it in OneProfile on your computer, then sign in here."));
  if (err.code === "TooManyRequestsException" || /attempts exceeded/i.test(err.detail)) return new SignInProblem(msg("Too many tries. Wait a few minutes, then try again."));
  if (err.code === "NotAuthorizedException" && /disabled/i.test(err.detail)) return new SignInProblem(msg("This account is turned off. Contact support from OneProfile on your computer."));
  if (err.code === "NotAuthorizedException") return new SignInProblem(msg("The email or password isn't right."));
  return new SignInProblem(msg("Signing in didn't work ({code}). Try again.", { code: err.code }));
}

export class PhoneAuth {
  private signIn_: SignIn | null = null;
  private devices: Record<string, Device> = {};
  private access: { token: string; expiresAt: number } | null = null;
  private refreshing: Promise<string | null> | null = null;
  /** A sign-in waiting on the authenticator's code. */
  private mfaStep: { email: string; username: string; session: string; device: Device | undefined } | null = null;
  private readonly cognito: Cognito;

  private readonly pool: string;

  constructor(
    private readonly kept: Pick<Kept, "get" | "set">,
    options: { cognito?: Cognito; userPoolId?: string } = {},
  ) {
    this.cognito = options.cognito ?? new Cognito({ region: CONFIG.region, clientId: CONFIG.clientId });
    // SRP's pool name: the user pool's id after its region's "_".
    this.pool = (options.userPoolId ?? CONFIG.userPoolId).split("_")[1] ?? "";
  }

  /** The sign-in kept, read as the app opens. */
  async load(): Promise<void> {
    this.signIn_ = await this.kept.get<SignIn>("signin");
    this.devices = (await this.kept.get<Record<string, Device>>("devices")) ?? {};
  }

  signedIn(): boolean {
    return !!this.signIn_;
  }

  email(): string | null {
    return this.signIn_?.email ?? null;
  }

  userId(): string | null {
    return this.signIn_?.userId ?? null;
  }

  /** Signs in with the account's email and password: "code" where the account asks for its authenticator's code next. */
  async signIn(email: string, password: string): Promise<"done" | "code"> {
    const address = email.trim().toLowerCase();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(address)) throw new SignInProblem(msg("Enter your account's email address."));
    if (!password) throw new SignInProblem(msg("Enter your password."));
    try {
      let device = this.devices[address];
      let answer: { username: string; answer: AuthAnswer };
      try {
        answer = await this.passwordSignIn(address, password, device);
      } catch (err) {
        // The device Cognito remembered is gone (forgotten, or the account made again): signed in as a new one.
        if (!device || !(err instanceof CognitoError) || !["ResourceNotFoundException", "NotAuthorizedException"].includes(err.code) || !/device/i.test(err.detail)) throw err;
        device = undefined;
        answer = await this.passwordSignIn(address, password, undefined);
      }
      if (device?.username !== answer.username) device = undefined;
      return await this.continueSignIn(address, answer.username, answer.answer, device);
    } catch (err) {
      throw problemOf(err);
    }
  }

  /** The authenticator's code, for a sign-in that asked for it. */
  async submitCode(code: string): Promise<"done"> {
    const step = this.mfaStep;
    if (!step) throw new SignInProblem(msg("Start signing in again."));
    const digits = code.replace(/\s/g, "");
    if (!/^\d{6}$/.test(digits)) throw new SignInProblem(msg("The code is the 6 digits your authenticator app shows."));
    try {
      const answer = await this.cognito.respond("SOFTWARE_TOKEN_MFA", { USERNAME: step.username, SOFTWARE_TOKEN_MFA_CODE: digits, ...(step.device ? { DEVICE_KEY: step.device.key } : {}) }, step.session);
      const outcome = await this.continueSignIn(step.email, step.username, answer, step.device);
      if (outcome !== "done") throw new SignInProblem(msg("Signing in didn't finish. Start again."));
      return outcome;
    } catch (err) {
      throw problemOf(err);
    }
  }

  private async passwordSignIn(email: string, password: string, device: Device | undefined): Promise<{ username: string; answer: AuthAnswer }> {
    const srp = new SrpSession(this.pool);
    const start = await this.cognito.initiateSrp(email, srp.srpA, device?.key);
    const params = start.ChallengeParameters ?? {};
    if (start.ChallengeName !== "PASSWORD_VERIFIER" || !params.USER_ID_FOR_SRP || !params.SRP_B || !params.SALT || !params.SECRET_BLOCK) throw new CognitoError("invalid-response", `Cognito answered with ${start.ChallengeName ?? "no challenge"}`);
    const username = params.USER_ID_FOR_SRP;
    const key = srp.key(username, password, params.SRP_B, params.SALT);
    const timestamp = cognitoTimestamp(new Date());
    const answer = await this.cognito.respond(
      "PASSWORD_VERIFIER",
      { USERNAME: username, PASSWORD_CLAIM_SECRET_BLOCK: params.SECRET_BLOCK, PASSWORD_CLAIM_SIGNATURE: srp.signature(key, username, params.SECRET_BLOCK, timestamp), TIMESTAMP: timestamp, ...(device?.username === username ? { DEVICE_KEY: device.key } : {}) },
      start.Session,
    );
    return { username, answer };
  }

  private async continueSignIn(email: string, username: string, first: AuthAnswer, device: Device | undefined): Promise<"done" | "code"> {
    let answer = first;
    for (let step = 0; step < 5; step++) {
      if (answer.AuthenticationResult) {
        await this.signedInWith(email, username, answer.AuthenticationResult, device);
        return "done";
      }
      if (answer.ChallengeName === "DEVICE_SRP_AUTH" && device) answer = await this.deviceSignIn(username, device, answer.Session);
      else if (answer.ChallengeName === "SOFTWARE_TOKEN_MFA" && answer.Session) {
        this.mfaStep = { email, username, session: answer.Session, device };
        return "code";
      } else if (answer.ChallengeName === "NEW_PASSWORD_REQUIRED") throw new SignInProblem(msg("Your account needs a new password first. Sign in to OneProfile on your computer to choose one, then sign in here."));
      else throw new SignInProblem(msg("Your account needs a sign-in step the phone can't take ({step}). Sign in on your computer first.", { step: answer.ChallengeName ?? "none named" }));
    }
    throw new SignInProblem(msg("Signing in didn't finish. Try again."));
  }

  private async deviceSignIn(username: string, device: Device, session: string | undefined): Promise<AuthAnswer> {
    const srp = new SrpSession(device.groupKey);
    const verifier = await this.cognito.respond("DEVICE_SRP_AUTH", { USERNAME: username, DEVICE_KEY: device.key, SRP_A: srp.srpA }, session);
    const params = verifier.ChallengeParameters ?? {};
    if (verifier.ChallengeName !== "DEVICE_PASSWORD_VERIFIER" || !params.SRP_B || !params.SALT || !params.SECRET_BLOCK) throw new CognitoError("invalid-response", `Cognito answered a device's sign-in with ${verifier.ChallengeName ?? "no challenge"}`);
    const key = srp.key(device.key, device.password, params.SRP_B, params.SALT);
    const timestamp = cognitoTimestamp(new Date());
    return this.cognito.respond(
      "DEVICE_PASSWORD_VERIFIER",
      { USERNAME: username, DEVICE_KEY: device.key, PASSWORD_CLAIM_SECRET_BLOCK: params.SECRET_BLOCK, PASSWORD_CLAIM_SIGNATURE: srp.signature(key, device.key, params.SECRET_BLOCK, timestamp), TIMESTAMP: timestamp },
      verifier.Session,
    );
  }

  /** The tokens are in: a new device remembered, the sign-in kept. */
  private async signedInWith(email: string, username: string, result: AuthenticationResult, device: Device | undefined): Promise<void> {
    if (!result.RefreshToken) throw new SignInProblem(msg("The sign-in service gave no sign-in to keep."));
    let remembered = device;
    if (result.NewDeviceMetadata) {
      const { DeviceKey: key, DeviceGroupKey: groupKey } = result.NewDeviceMetadata;
      const secret = deviceSecret(groupKey, key);
      const confirmed = await this.cognito.confirmDevice(result.AccessToken, key, secret.verifierConfig, `OneProfile phone app (${phoneKind()})`);
      if (confirmed.UserConfirmationNecessary) await this.cognito.rememberDevice(result.AccessToken, key);
      remembered = { username, key, groupKey, password: secret.password };
    }
    if (remembered) this.devices = { ...this.devices, [email]: remembered };
    this.signIn_ = { email, username, userId: subjectOf(result.AccessToken), refreshToken: result.RefreshToken };
    this.access = { token: result.AccessToken, expiresAt: Date.now() + result.ExpiresIn * 1000 };
    this.mfaStep = null;
    await this.kept.set("devices", this.devices);
    await this.kept.set("signin", this.signIn_);
  }

  /** An access token for the API, fresh, or null signed out. A refresh the service refuses (revoked, expired) ends the sign-in. */
  async token(): Promise<string | null> {
    const signIn = this.signIn_;
    if (!signIn) return null;
    if (this.access && this.access.expiresAt - Date.now() > MARGIN_MS) return this.access.token;
    this.refreshing ??= (async () => {
      try {
        const device = this.devices[signIn.email];
        const answer = await this.cognito.refresh(signIn.refreshToken, device?.username === signIn.username ? device.key : undefined);
        const result = answer.AuthenticationResult;
        if (!result?.AccessToken) throw new CognitoError("invalid-response", "No token");
        this.access = { token: result.AccessToken, expiresAt: Date.now() + result.ExpiresIn * 1000 };
        return result.AccessToken;
      } catch (err) {
        if (err instanceof CognitoError && err.code === "NotAuthorizedException") {
          await this.end();
          return null;
        }
        throw problemOf(err);
      } finally {
        this.refreshing = null;
      }
    })();
    return this.refreshing;
  }

  /** Signs out here, the sign-in revoked with the service; the phone stays a remembered device of the account. */
  async signOut(): Promise<void> {
    const signIn = this.signIn_;
    await this.end();
    if (signIn) await this.cognito.revokeToken(signIn.refreshToken).catch(() => undefined);
  }

  /** The sign-in ended (the backend said so, or the service refused its refresh): forgotten here. `forgetDevice` too where the account is gone. */
  async end(forgetDevice = false): Promise<void> {
    const email = this.signIn_?.email;
    this.signIn_ = null;
    this.access = null;
    this.mfaStep = null;
    await this.kept.set("signin", null);
    if (forgetDevice && email) {
      const { [email]: _gone, ...rest } = this.devices;
      this.devices = rest;
      await this.kept.set("devices", this.devices);
    }
  }
}

/** What kind of phone this is, as the computer's Phone card names it: "iPhone", "iPad", "Android phone", or "Phone". */
export function phoneKind(agent = typeof navigator === "undefined" ? "" : navigator.userAgent): string {
  if (/iPhone/.test(agent)) return "iPhone";
  if (/iPad/.test(agent) || (/Macintosh/.test(agent) && typeof navigator !== "undefined" && navigator.maxTouchPoints > 1)) return "iPad";
  if (/Android/.test(agent)) return "Android phone";
  return "Phone";
}

/** Its platform, as the backend takes it: ios, android or other. */
export function phonePlatform(agent = typeof navigator === "undefined" ? "" : navigator.userAgent): "ios" | "android" | "other" {
  const kind = phoneKind(agent);
  return kind === "iPhone" || kind === "iPad" ? "ios" : kind === "Android phone" ? "android" : "other";
}
