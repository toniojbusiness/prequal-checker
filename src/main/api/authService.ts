import { readFileSync } from "node:fs";
import { passwordProblem } from "../../shared/password";
import type { AccountDocument, AuthStep, AuthView } from "../../shared/types";
import { stamp, updateShared, writeAtomic } from "../files";
import { VAULT_UNAVAILABLE, type Vault } from "../profiles";
import type { ApiClient } from "./apiClient";
import { type AuthAnswer, type AuthenticationResult, Cognito, CognitoError } from "../../shared/cognito";
import type { BackendConfig } from "./config";
import type { Me, TermsAccepted } from "./contract";
import { referralCodeOf } from "./rewardsService";
import { cognitoTimestamp, deviceSecret, SrpSession } from "../../shared/srp";
import { documentUrl, TERMS } from "./terms";

/**
 * Signing in to the OneProfile account, with Cognito's user pool (docs/aws-architecture.md,
 * "Signing in"), in the main process alone:
 *
 * - The password is used once, for the sign-up or the SRP proof of the sign-in it was typed for
 *   (srp.ts), and is never kept or logged. So is a password reset's code.
 * - The refresh token and this computer's device secret (Cognito remembers every device, and binds
 *   its refresh token to it) are the only secrets kept: encrypted with the OS key, as the profiles'
 *   files are, in userData/auth.json, under the user pool they belong to.
 * - The access token is kept only in memory, and refreshed before it expires. No token, password
 *   or code ever goes to the renderer: it is shown an AuthView.
 *
 * The app, a spool runner and command-line runs share userData, and so the sign-in: each reads
 * auth.json again when it changed, and only the app signs in or out.
 */

/** How long before an access token expires it is refreshed. */
const REFRESH_MARGIN_MS = 5 * 60_000;

/** What the card says once this computer was removed from the account (docs/api-contract.md, DELETE /devices/{installationId}). */
export const REMOVED_NOTICE = "This computer was removed from your OneProfile account, so it's signed out here. Sign in again to add it back, if your plan has room for it.";

/** Where the account's password was reset (an answer of 401 signed_out): every computer signed in was signed out. */
export const PASSWORD_RESET_NOTICE = "Your OneProfile password was reset, which signed out every computer on your account. Sign in with the new password.";

/** Where the account was deleted on another computer (an answer of 401 account_deleted). */
export const DELETED_ELSEWHERE_NOTICE = "This OneProfile account was deleted, so it's signed out here.";

/** A sign-in that proved the password just now, for a request that needs one (DELETE /account): its tokens, never kept. */
export interface PasswordProof {
  accessToken: string;
  refreshToken: string;
}

/** On the computer that reset it. */
export const RESET_NOTICE = "Your password is changed, and every computer signed in to your account is signed out. Sign in with the new password.";

/** This computer, as Cognito remembers it for an account. */
interface StoredDevice {
  /** The account's USER_ID_FOR_SRP, which the device's sign-in names. */
  username: string;
  key: string;
  groupKey: string;
  /** The device's own random password, its SRP secret: never the account's. */
  password: string;
}

interface StoredSession {
  email: string;
  username: string;
  userId: string;
  refreshToken: string;
}

/** What auth.json keeps for one user pool, encrypted: the sign-in, and the devices of the accounts signed in here, by email. */
interface Sealed {
  session: StoredSession | null;
  devices: Record<string, StoredDevice>;
}

const EMPTY: Sealed = { session: null, devices: {} };

/** A step waiting on an emailed code: a password reset's. */
type CodeStep = { email: string; sentTo: string | null };
/** A sign-in's challenge waiting on the user: its Cognito session never leaves the main process. */
type ChallengeStep = { email: string; username: string; session: string; device: StoredDevice | undefined };

/** A flow's step, kept in memory. */
type Flow = ({ kind: "reset-password" } & CodeStep) | ({ kind: "new-password" } & ChallengeStep) | ({ kind: "mfa" } & ChallengeStep);

export interface AuthServiceOptions {
  /** The backend this build signs in to: unconfigured, no one can. */
  config: BackendConfig;
  /** userData/auth.json. */
  file: string;
  /** What encrypts it: the OS key (safeStorage). */
  vault: Vault;
  /** The API, for the account's terms (GET /me, POST /terms): null while the build names none. */
  api?: () => ApiClient | null;
  /** The device's name as Cognito lists it: the platform's, never the computer's own name. */
  platform?: NodeJS.Platform;
  userAgent?: string;
  /** The user pool's API: a stand-in's, in tests. */
  cognito?: Cognito;
  now?: () => number;
  /** Run as a sign-out begins, while the sign-in still works: the account's session is given up (sessionService.ts). Its failure doesn't stop the sign-out. */
  beforeSignOut?: () => Promise<void>;
  /** A friend's referral code typed at sign-up, once the new account's terms are accepted: entered with the backend (rewardsService.ts). */
  referred?: (code: string) => Promise<unknown>;
}

/** A message for the user, from a step they took. */
class AuthProblem extends Error {}

export class AuthService {
  private flow: Flow | null = null;
  /** The terms checkbox ticked at sign-up, for the account it was ticked for: accepted with the backend at its first sign-in, with the friend's referral code typed then. */
  private agreed: { email: string; version: string; referral: string | null } | null = null;
  private access: { token: string; expiresAt: number; refreshToken: string } | null = null;
  private refreshing: Promise<string | null> | null = null;
  private checking: Promise<void> | null = null;
  /** The signed-in account's terms, as GET /me said them, for the refresh token they were asked with. */
  private terms: { refreshToken: string; state: "accepted" | "required"; current: string } | null = null;
  private lastEmail: string | null = null;
  /** The account this process made, by its email: its first sign-in shows its trial before the app (accessGate.ts). */
  private madeHere: string | null = null;
  private notice: string | null = null;
  private cache: { stamp: string; sealed: Sealed } | null = null;
  private readonly listeners = new Set<(view: AuthView) => void>();
  private readonly cognito: Cognito | null;

  constructor(private readonly options: AuthServiceOptions) {
    const { config } = options;
    this.cognito = config.state !== "configured" ? null : (options.cognito ?? new Cognito({ region: config.region, clientId: config.userPoolClientId, ...(config.cognitoUrl ? { endpoint: config.cognitoUrl } : {}), ...(options.userAgent ? { userAgent: options.userAgent } : {}) }));
  }

  /** Whether someone is signed in here. */
  signedIn(): boolean {
    return !!this.read().session;
  }

  /** Whether the account signed in was made by this process's sign-up, just now. */
  signedUpHere(): boolean {
    const session = this.read().session;
    return !!session && !!this.madeHere && session.email.trim().toLowerCase() === this.madeHere;
  }

  /** The signed-in account's user id (its access token's subject), or null while no one is signed in. */
  userId(): string | null {
    return this.read().session?.userId || null;
  }

  /** An access token for the API, fresh, or null while no one is signed in. */
  async accessToken(): Promise<string | null> {
    const session = this.read().session;
    if (!session) {
      this.access = null;
      return null;
    }
    if (this.access?.refreshToken === session.refreshToken && this.access.expiresAt - this.now() > REFRESH_MARGIN_MS) return this.access.token;
    this.refreshing ??= this.refresh(session).finally(() => (this.refreshing = null));
    return this.refreshing;
  }

  /** The account for the sidebar. */
  view(): AuthView {
    const session = this.read().session;
    const terms = session && this.terms?.refreshToken === session.refreshToken ? this.terms.state : session ? "unknown" : null;
    return { available: !!this.cognito, email: session?.email ?? null, step: session ? null : stepOf(this.flow), terms, lastEmail: this.lastEmail, notice: this.notice };
  }

  /**
   * The account now; signed in, the backend is asked whether the current terms are accepted, once a
   * sign-in, and its answer told to onChange's listeners (offline, it is asked again the next time).
   */
  current(): AuthView {
    const session = this.read().session;
    if (session && this.terms?.refreshToken !== session.refreshToken && !this.checking) {
      this.checking = this.checkTerms().finally(() => {
        this.checking = null;
        this.notify();
      });
    }
    return this.view();
  }

  /** Where the terms of service or privacy policy is published for this build's backend, to open in the browser. */
  documentUrl(document: AccountDocument): string | null {
    return documentUrl(document, this.options.config);
  }

  /** Tells `listener` of each change no request answered: a sign-in that ended, another process's sign-in. */
  onChange(listener: (view: AuthView) => void): void {
    this.listeners.add(listener);
  }

  /**
   * Makes an account for `email`, and signs in to it with the same password: the backend checks the
   * email's shape and that its domain takes email, and confirms the account at once, so there is no
   * code to wait for. `agreed` is the required terms checkbox, accepted with the backend at the first sign-in,
   * and `referralCode` a friend's (none for ""), entered then: one that can't be a code is refused here, before any account is made.
   */
  async signUp(email: string, password: string, agreed: boolean, referralCode = ""): Promise<AuthView> {
    const cognito = this.cognitoOrFail();
    const address = emailOf(email);
    if (!agreed) throw new AuthProblem("Tick the box to agree to the Terms of Service and Privacy Policy.");
    const referral = referralCode.trim() ? referralCodeOf(referralCode) : null;
    if (referralCode.trim() && !referral) throw new AuthProblem("A referral code is 8 letters and numbers, like K7Q2M9XD. Check it, or leave it empty.");
    const weak = passwordProblem(password);
    if (weak) throw new AuthProblem(weak);
    this.begin(address);
    try {
      const answer = await cognito.signUp(address, password);
      if (!answer.UserConfirmed) throw new AuthProblem("Your account was made, but couldn't be confirmed. Contact support.");
    } catch (err) {
      throw problem(err, "sign-up");
    }
    this.agreed = { email: address, version: TERMS.version, referral };
    this.madeHere = address;
    return this.signIn(address, password);
  }

  /** Emails the password reset's code again. */
  async resendCode(): Promise<AuthView> {
    const flow = this.flow;
    if (flow?.kind !== "reset-password") throw new AuthProblem("There's no code to send again: start over.");
    try {
      const answer = await this.cognitoOrFail().forgotPassword(flow.email);
      this.flow = { ...flow, sentTo: answer.CodeDeliveryDetails?.Destination ?? flow.sentTo };
      this.notice = "A new code is on its way.";
      return this.view();
    } catch (err) {
      throw problem(err, "code");
    }
  }

  /** Signs in with SRP: the password proves itself, and is dropped once this sign-in's proof is made. */
  async signIn(email: string, password: string): Promise<AuthView> {
    const address = emailOf(email);
    if (!password) throw new AuthProblem("Enter your password.");
    this.cognitoOrFail();
    this.begin(address);
    try {
      // The sign-in is kept encrypted: where the OS can't, it isn't made at all.
      this.options.vault.encrypt("");
      let device: StoredDevice | undefined = this.read().devices[address];
      let answer: { username: string; answer: AuthAnswer };
      try {
        answer = await this.passwordSignIn(address, password, device);
      } catch (err) {
        // The device Cognito remembered is gone (forgotten, or the account made again): sign in as a new one.
        if (!device || !(err instanceof CognitoError) || !["ResourceNotFoundException", "NotAuthorizedException"].includes(err.code) || !/device/i.test(err.detail)) throw err;
        device = undefined;
        answer = await this.passwordSignIn(address, password, undefined);
      }
      // Another account's device, of an account once made with this email.
      if (device?.username !== answer.username) device = undefined;
      return await this.continueSignIn(address, answer.username, answer.answer, device);
    } catch (err) {
      if (err instanceof CognitoError && err.code === "PasswordResetRequiredException") return this.startReset(address, "Your password has to be changed. We emailed you a code to choose a new one.");
      throw problem(err, "sign-in");
    }
  }

  /** The new password an account an administrator made chooses at its first sign-in. */
  async setNewPassword(password: string): Promise<AuthView> {
    const flow = this.flowOf("new-password");
    const weak = passwordProblem(password);
    if (weak) throw new AuthProblem(weak);
    try {
      const answer = await this.cognitoOrFail().respond("NEW_PASSWORD_REQUIRED", { USERNAME: flow.username, NEW_PASSWORD: password, ...(flow.device ? { DEVICE_KEY: flow.device.key } : {}) }, flow.session);
      return await this.continueSignIn(flow.email, flow.username, answer, flow.device);
    } catch (err) {
      throw problem(err, "new-password");
    }
  }

  async submitMfaCode(code: string): Promise<AuthView> {
    const flow = this.flowOf("mfa");
    try {
      const answer = await this.cognitoOrFail().respond("SOFTWARE_TOKEN_MFA", { USERNAME: flow.username, SOFTWARE_TOKEN_MFA_CODE: codeOf(code), ...(flow.device ? { DEVICE_KEY: flow.device.key } : {}) }, flow.session);
      return await this.continueSignIn(flow.email, flow.username, answer, flow.device);
    } catch (err) {
      throw problem(err, "code");
    }
  }

  /** Emails a code for choosing a new password. */
  async forgotPassword(email: string): Promise<AuthView> {
    const address = emailOf(email);
    this.cognitoOrFail();
    this.begin(address);
    return this.startReset(address, null);
  }

  async resetPassword(code: string, password: string): Promise<AuthView> {
    const flow = this.flowOf("reset-password");
    const weak = passwordProblem(password);
    if (weak) throw new AuthProblem(weak);
    try {
      await this.cognitoOrFail().confirmForgotPassword(flow.email, codeOf(code), password);
    } catch (err) {
      throw problem(err, "reset");
    }
    this.flow = null;
    this.notice = RESET_NOTICE;
    return this.view();
  }

  /** Accepts the current terms for the signed-in account (POST /terms). */
  async acceptTerms(): Promise<AuthView> {
    const session = this.read().session;
    if (!session) throw new AuthProblem("Sign in first.");
    const api = this.options.api?.();
    if (!api) throw new AuthProblem("This build of the app has no backend to record your agreement with.");
    const version = this.terms?.refreshToken === session.refreshToken ? this.terms.current : TERMS.version;
    try {
      const answer = await api.post<TermsAccepted>("/terms", { version });
      this.terms = { refreshToken: session.refreshToken, state: answer.terms.accepted === answer.terms.current ? "accepted" : "required", current: answer.terms.current };
    } catch {
      throw new AuthProblem("Your agreement couldn't be recorded: the backend didn't answer. Check your internet connection and try again.");
    }
    this.notice = null;
    return this.view();
  }

  /** Signs out here, and ends the sign-in with Cognito: its refresh token, and the access tokens it gave, are revoked. */
  async signOut(): Promise<AuthView> {
    if (this.read().session) await this.options.beforeSignOut?.().catch(() => undefined);
    const session = this.read().session;
    this.flow = null;
    this.agreed = null;
    this.madeHere = null;
    this.access = null;
    this.terms = null;
    this.notice = null;
    if (!session) return this.view();
    this.lastEmail = session.email;
    // This computer stays a remembered device of the account, for its next sign-in here.
    this.write((sealed) => ({ ...sealed, session: null }));
    try {
      await this.cognitoOrFail().revokeToken(session.refreshToken);
    } catch {
      this.notice = "Signed out here. The sign-in service couldn't be reached to end the sign-in itself, which ends on its own within 30 days.";
    }
    return this.view();
  }

  /**
   * This computer was removed from the account (an answer of 403 device_removed, or GET /me's
   * device REMOVED): its sign-in is over, and ends here too, saying why. Cognito forgot its device,
   * so the next sign-in here is a new device's, with a code of its own.
   */
  removedHere(): void {
    const session = this.read().session;
    if (session) this.endSession(session.refreshToken, REMOVED_NOTICE);
  }

  /**
   * The account's password was reset (an answer of 401 signed_out): the backend signed out every
   * computer on it (backend/src/handlers/postConfirmation.ts), and this sign-in ends here too,
   * saying why. Its refresh token was revoked with the rest.
   */
  signedOutByReset(): void {
    const session = this.read().session;
    if (session) this.endSession(session.refreshToken, PASSWORD_RESET_NOTICE);
  }

  /**
   * Proves the signed-in account's password again, for a request that needs a sign-in made just now
   * (DELETE /account): a sign-in of its own, as this computer's remembered device, whose tokens are
   * answered and never kept (the one kept here goes on as it was). "code" where the account asks
   * for its authenticator's code and none was given: asked again with it.
   */
  async confirmPassword(password: string, code = ""): Promise<PasswordProof | "code"> {
    const session = this.read().session;
    if (!session) throw new AuthProblem("Sign in first.");
    if (!password) throw new AuthProblem("Enter your password.");
    const email = emailOf(session.email);
    let device: StoredDevice | undefined = this.read().devices[email];
    try {
      let signIn: { username: string; answer: AuthAnswer };
      try {
        signIn = await this.passwordSignIn(email, password, device);
      } catch (err) {
        if (!device || !(err instanceof CognitoError) || !["ResourceNotFoundException", "NotAuthorizedException"].includes(err.code) || !/device/i.test(err.detail)) throw err;
        device = undefined;
        signIn = await this.passwordSignIn(email, password, undefined);
      }
      if (signIn.username !== session.username) throw new AuthProblem("That password is for another account.");
      if (device?.username !== signIn.username) device = undefined;
      let answer = signIn.answer;
      for (let step = 0; step < 5 && !answer.AuthenticationResult; step++) {
        if (answer.ChallengeName === "DEVICE_SRP_AUTH" && device) answer = await this.deviceSignIn(signIn.username, device, answer.Session);
        else if (answer.ChallengeName === "SOFTWARE_TOKEN_MFA" && answer.Session) {
          if (!code.trim()) return "code";
          answer = await this.cognitoOrFail().respond("SOFTWARE_TOKEN_MFA", { USERNAME: signIn.username, SOFTWARE_TOKEN_MFA_CODE: codeOf(code), ...(device ? { DEVICE_KEY: device.key } : {}) }, answer.Session);
        } else throw new AuthProblem(`Your account needs a sign-in step the app can't take here (${answer.ChallengeName ?? "none named"}). Sign out and in again first.`);
      }
      const result = answer.AuthenticationResult;
      if (!result?.AccessToken || !result.RefreshToken) throw new CognitoError("invalid-response", "Cognito's sign-in gave no tokens");
      return { accessToken: result.AccessToken, refreshToken: result.RefreshToken };
    } catch (err) {
      throw problem(err, "confirm");
    }
  }

  /** Ends a sign-in confirmPassword made, its request done or failed: its refresh token revoked. A failure is no matter: it ends on its own. */
  async dropProof(proof: PasswordProof): Promise<void> {
    await this.cognito?.revokeToken(proof.refreshToken).catch(() => undefined);
  }

  /**
   * The account signed in here was deleted (DELETE /account, here; or an answer of 401
   * account_deleted, elsewhere): its sign-in ends here, and this computer's remembered device of it
   * is forgotten, as the user pool forgot it with the account. `notice` says so.
   */
  accountDeleted(notice: string = DELETED_ELSEWHERE_NOTICE): void {
    const session = this.read().session;
    this.flow = null;
    this.agreed = null;
    this.madeHere = null;
    // Ended already (another request was refused for it a moment before): what it says is said all the same.
    if (session) {
      this.write((sealed) => {
        if (sealed.session?.refreshToken !== session.refreshToken) return sealed;
        const { [emailOf(session.email)]: _gone, ...devices } = sealed.devices;
        return { session: null, devices };
      });
    }
    this.lastEmail = null;
    this.access = null;
    this.terms = null;
    this.notice = notice;
    this.notify();
  }

  /** Says `notice` on the card, signed in or out: what happened after a request answered (a deleted account's profiles here). */
  tell(notice: string): void {
    this.notice = notice;
    this.notify();
  }

  /**
   * A request was refused for the terms (403 terms_required): newer ones came out since they were
   * asked. They are asked again, and the card asks for them once the backend says.
   */
  termsRefused(): void {
    if (!this.read().session) return;
    this.terms = null;
    this.current();
  }

  /** Ends the step under way. */
  cancel(): AuthView {
    this.flow = null;
    this.notice = null;
    return this.view();
  }

  private async passwordSignIn(email: string, password: string, device: StoredDevice | undefined): Promise<{ username: string; answer: AuthAnswer }> {
    const cognito = this.cognitoOrFail();
    const srp = new SrpSession(this.poolName());
    const start = await cognito.initiateSrp(email, srp.srpA, device?.key);
    const params = start.ChallengeParameters ?? {};
    if (start.ChallengeName !== "PASSWORD_VERIFIER" || !params.USER_ID_FOR_SRP || !params.SRP_B || !params.SALT || !params.SECRET_BLOCK) throw new CognitoError("invalid-response", `Cognito answered an SRP sign-in with ${start.ChallengeName ?? "no challenge"}`);
    const username = params.USER_ID_FOR_SRP;
    const key = srp.key(username, password, params.SRP_B, params.SALT);
    const timestamp = cognitoTimestamp(new Date(this.now()));
    const answer = await cognito.respond(
      "PASSWORD_VERIFIER",
      {
        USERNAME: username,
        PASSWORD_CLAIM_SECRET_BLOCK: params.SECRET_BLOCK,
        PASSWORD_CLAIM_SIGNATURE: srp.signature(key, username, params.SECRET_BLOCK, timestamp),
        TIMESTAMP: timestamp,
        ...(device?.username === username ? { DEVICE_KEY: device.key } : {}),
      },
      start.Session,
    );
    return { username, answer };
  }

  /** Answers Cognito's next challenge, or asks the user for it, until the sign-in has its tokens. */
  private async continueSignIn(email: string, username: string, first: AuthAnswer, device: StoredDevice | undefined): Promise<AuthView> {
    let answer = first;
    for (let step = 0; step < 5; step++) {
      if (answer.AuthenticationResult) return this.signedInWith(email, username, answer.AuthenticationResult, device);
      const challenge = answer.ChallengeName;
      if (challenge === "DEVICE_SRP_AUTH" && device) {
        answer = await this.deviceSignIn(username, device, answer.Session);
      } else if ((challenge === "NEW_PASSWORD_REQUIRED" || challenge === "SOFTWARE_TOKEN_MFA") && answer.Session) {
        this.flow = { kind: challenge === "NEW_PASSWORD_REQUIRED" ? "new-password" : "mfa", email, username, session: answer.Session, device };
        return this.view();
      } else {
        throw new AuthProblem(`This account needs a sign-in step the app can't take yet (${challenge ?? "none named"}). Contact support.`);
      }
    }
    throw new AuthProblem("Signing in didn't finish. Try again.");
  }

  /** DEVICE_SRP_AUTH: this computer proves it is the remembered device, with its own secret. */
  private async deviceSignIn(username: string, device: StoredDevice, session: string | undefined): Promise<AuthAnswer> {
    const cognito = this.cognitoOrFail();
    const srp = new SrpSession(device.groupKey);
    const verifier = await cognito.respond("DEVICE_SRP_AUTH", { USERNAME: username, DEVICE_KEY: device.key, SRP_A: srp.srpA }, session);
    const params = verifier.ChallengeParameters ?? {};
    if (verifier.ChallengeName !== "DEVICE_PASSWORD_VERIFIER" || !params.SRP_B || !params.SALT || !params.SECRET_BLOCK) throw new CognitoError("invalid-response", `Cognito answered a device's sign-in with ${verifier.ChallengeName ?? "no challenge"}`);
    const key = srp.key(device.key, device.password, params.SRP_B, params.SALT);
    const timestamp = cognitoTimestamp(new Date(this.now()));
    return cognito.respond(
      "DEVICE_PASSWORD_VERIFIER",
      { USERNAME: username, DEVICE_KEY: device.key, PASSWORD_CLAIM_SECRET_BLOCK: params.SECRET_BLOCK, PASSWORD_CLAIM_SIGNATURE: srp.signature(key, device.key, params.SECRET_BLOCK, timestamp), TIMESTAMP: timestamp },
      verifier.Session,
    );
  }

  /** The tokens are in: remembers a new device, keeps the sign-in, and accepts the terms ticked at sign-up. */
  private async signedInWith(email: string, username: string, result: AuthenticationResult, device: StoredDevice | undefined): Promise<AuthView> {
    const cognito = this.cognitoOrFail();
    if (!result.RefreshToken) throw new CognitoError("invalid-response", "Cognito's sign-in gave no refresh token");
    let remembered = device;
    if (result.NewDeviceMetadata) {
      const { DeviceKey: key, DeviceGroupKey: groupKey } = result.NewDeviceMetadata;
      const secret = deviceSecret(groupKey, key);
      const confirmed = await cognito.confirmDevice(result.AccessToken, key, secret.verifierConfig, `OneProfile on ${platformName(this.options.platform ?? process.platform)}`);
      if (confirmed.UserConfirmationNecessary) await cognito.rememberDevice(result.AccessToken, key);
      remembered = { username, key, groupKey, password: secret.password };
    }
    const claims = jwtClaims(result.IdToken);
    const shown = typeof claims.email === "string" && claims.email ? claims.email : email;
    const session: StoredSession = { email: shown, username, userId: typeof claims.sub === "string" ? claims.sub : "", refreshToken: result.RefreshToken };
    this.write((sealed) => ({ session, devices: { ...sealed.devices, ...(remembered ? { [email]: remembered } : {}) } }));
    this.access = { token: result.AccessToken, expiresAt: this.now() + result.ExpiresIn * 1000, refreshToken: result.RefreshToken };
    this.flow = null;
    this.notice = null;
    this.lastEmail = shown;
    await this.checkTerms();
    return this.view();
  }

  /** Asks the backend whether the current terms are accepted, accepting them for an account whose sign-up just ticked them. */
  private async checkTerms(): Promise<void> {
    const session = this.read().session;
    const api = this.options.api?.();
    if (!session || !api) return;
    try {
      // Soon, as the Account card waits on it; offline, it is asked again the next time the card is shown.
      const me = await api.get<Me>("/me", { timeoutMs: 5000, retries: 1 });
      if (!me.terms) return;
      const { current, accepted } = me.terms;
      this.terms = { refreshToken: session.refreshToken, state: accepted === current ? "accepted" : "required", current };
      const ticked = this.agreed;
      if (this.terms.state === "required" && ticked && ticked.email === emailOf(session.email) && ticked.version === current) {
        const answer = await api.post<TermsAccepted>("/terms", { version: current });
        this.terms = { ...this.terms, state: answer.terms.accepted === answer.terms.current ? "accepted" : "required" };
        this.agreed = null;
        // A new account, its terms accepted: the friend's code it was made with is entered now, before any plan.
        if (ticked.referral) await this.options.referred?.(ticked.referral).catch(() => undefined);
      }
    } catch {
      // Not known yet ("unknown"): asked again the next time the card is shown.
    }
  }

  private async refresh(session: StoredSession): Promise<string | null> {
    const device = this.read().devices[emailOf(session.email)];
    try {
      const answer = await this.cognitoOrFail().refresh(session.refreshToken, device?.username === session.username ? device.key : undefined);
      const result = answer.AuthenticationResult;
      if (!result?.AccessToken) throw new CognitoError("invalid-response", "Cognito's refresh gave no access token");
      this.access = { token: result.AccessToken, expiresAt: this.now() + result.ExpiresIn * 1000, refreshToken: session.refreshToken };
      return result.AccessToken;
    } catch (err) {
      // Revoked (signed out elsewhere), expired after 30 days, or its device forgotten (this computer
      // removed from the account): this sign-in is over.
      if (!(err instanceof CognitoError) || err.code !== "NotAuthorizedException") throw err;
      this.endSession(session.refreshToken, "Your sign-in has ended. Sign in again.");
      return null;
    }
  }

  /** Forgets the sign-in of `refreshToken`, if it is still the one kept (another process may have signed in anew). */
  private endSession(refreshToken: string, notice: string): void {
    let ended = false;
    this.write((sealed) => {
      if (sealed.session?.refreshToken !== refreshToken) return sealed;
      ended = true;
      this.lastEmail = sealed.session.email;
      return { ...sealed, session: null };
    });
    this.access = null;
    if (!ended) return;
    this.terms = null;
    this.notice = notice;
    this.notify();
  }

  private notify(): void {
    const view = this.view();
    for (const listener of this.listeners) listener(view);
  }

  private async startReset(email: string, notice: string | null): Promise<AuthView> {
    try {
      const answer = await this.cognitoOrFail().forgotPassword(email);
      this.flow = { kind: "reset-password", email, sentTo: answer.CodeDeliveryDetails?.Destination ?? null };
      this.notice = notice;
      return this.view();
    } catch (err) {
      throw problem(err, "reset");
    }
  }

  /** A new flow for `email`: the last one's step and notice go. */
  private begin(email: string): void {
    this.flow = null;
    this.notice = null;
    this.lastEmail = email;
  }

  private flowOf<K extends Flow["kind"]>(kind: K): Extract<Flow, { kind: K }> {
    if (this.flow?.kind !== kind) throw new AuthProblem("That step is over: start again.");
    return this.flow as Extract<Flow, { kind: K }>;
  }

  private cognitoOrFail(): Cognito {
    if (!this.cognito) throw new AuthProblem("This build of the app has no account service to sign in to.");
    return this.cognito;
  }

  /** The user pool's name, as SRP takes it: its id after the region. */
  private poolName(): string {
    const { config } = this.options;
    return config.state === "configured" ? (config.userPoolId.split("_")[1] ?? "") : "";
  }

  private now(): number {
    return this.options.now?.() ?? Date.now();
  }

  /** What auth.json keeps for this build's user pool, read again only once the file changed. */
  private read(): Sealed {
    const { config, file } = this.options;
    if (config.state !== "configured") return EMPTY;
    const current = stamp(file);
    if (this.cache?.stamp === current) return this.cache.sealed;
    const sealed = this.load(config.userPoolId);
    this.cache = { stamp: current, sealed };
    return sealed;
  }

  private load(pool: string): Sealed {
    let entry: unknown;
    try {
      entry = (JSON.parse(readFileSync(this.options.file, "utf8")) as { pools?: Record<string, unknown> }).pools?.[pool];
    } catch {
      return EMPTY;
    }
    if (typeof entry !== "string") return EMPTY;
    try {
      return sealedFrom(JSON.parse(this.options.vault.decrypt(Buffer.from(entry, "base64"))));
    } catch (err) {
      if ((err as { code?: unknown }).code === VAULT_UNAVAILABLE) throw err;
      // Sealed with another key (copied from another computer or user), or damaged: no sign-in. The next one writes it anew.
      return EMPTY;
    }
  }

  /**
   * Changes this pool's entry, with the file's lock held, so another process's change made meanwhile
   * is kept; the other pools' entries (another build's sign-in) are kept as they were.
   */
  private write(change: (sealed: Sealed) => Sealed): void {
    const { config, file, vault } = this.options;
    if (config.state !== "configured") return;
    updateShared(file, () => {
      let pools: Record<string, unknown> = {};
      try {
        const parsed = JSON.parse(readFileSync(file, "utf8")) as { pools?: unknown };
        if (parsed.pools && typeof parsed.pools === "object") pools = parsed.pools as Record<string, unknown>;
      } catch {
        // None yet, or damaged: written anew.
      }
      const next = change(this.load(config.userPoolId));
      pools[config.userPoolId] = vault.encrypt(JSON.stringify(next)).toString("base64");
      writeAtomic(file, `${JSON.stringify({ format: 1, pools }, null, 2)}\n`);
      this.cache = { stamp: stamp(file), sealed: next };
    });
  }
}

function stepOf(flow: Flow | null): AuthStep | null {
  if (!flow) return null;
  if (flow.kind === "reset-password") return { kind: flow.kind, email: flow.email, sentTo: flow.sentTo };
  return { kind: flow.kind, email: flow.email };
}

/** What auth.json's decrypted entry holds, checked: anything else is no sign-in. */
function sealedFrom(value: unknown): Sealed {
  const { session, devices } = (value ?? {}) as Partial<Sealed>;
  const text = (v: unknown): v is string => typeof v === "string" && v.length > 0;
  const validSession = session && text(session.email) && text(session.username) && text(session.refreshToken) ? { email: session.email, username: session.username, userId: typeof session.userId === "string" ? session.userId : "", refreshToken: session.refreshToken } : null;
  const validDevices: Record<string, StoredDevice> = {};
  for (const [email, d] of Object.entries(devices && typeof devices === "object" ? devices : {})) {
    if (d && text(d.username) && text(d.key) && text(d.groupKey) && text(d.password)) validDevices[email] = { username: d.username, key: d.key, groupKey: d.groupKey, password: d.password };
  }
  return { session: validSession, devices: validDevices };
}

/** An email as the account goes by it: trimmed and in lower case, as Cognito compares them. */
function emailOf(email: string): string {
  const address = String(email ?? "").trim().toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(address)) throw new AuthProblem("Enter your email address.");
  return address;
}

function codeOf(code: string): string {
  const digits = String(code ?? "").replace(/\s/g, "");
  if (!/^\d{6}$/.test(digits)) throw new AuthProblem("Enter the 6-digit code.");
  return digits;
}

function platformName(platform: NodeJS.Platform): string {
  return platform === "darwin" ? "macOS" : platform === "win32" ? "Windows" : platform === "linux" ? "Linux" : platform;
}

/** A token's claims, for what the app shows (the account's email and id): it came from Cognito over TLS, and the API checks every token itself. */
function jwtClaims(token: string): Record<string, unknown> {
  try {
    return JSON.parse(Buffer.from(token.split(".")[1] ?? "", "base64url").toString("utf8")) as Record<string, unknown>;
  } catch {
    return {};
  }
}

type During = "sign-up" | "sign-in" | "code" | "new-password" | "reset" | "confirm";

/** Why the backend refused a new account's email, in words, by the code in brackets its message starts with. */
function signUpRefusal(detail: string): string {
  const code = /\[(email_[a-z_]+)\]/.exec(detail)?.[1];
  if (code === "email_syntax") return "Enter a valid email address.";
  if (code === "email_no_domain") return "That email's domain doesn't exist. Check the address for a typo.";
  if (code === "email_no_mail") return "That email's domain doesn't take email. Use an address you get email at.";
  if (code === "email_unchecked") return "That email couldn't be checked just now. Try again in a minute.";
  return "That email can't be used for an account. Check it and try again.";
}

/** `err` in words for the user, for the step it happened at: never Cognito's internals, a password or a code. */
export function problem(err: unknown, during: During): Error {
  if (err instanceof AuthProblem) return err;
  if ((err as { code?: unknown } | null)?.code === VAULT_UNAVAILABLE) return new AuthProblem("This computer can't keep a sign-in safely: its keychain isn't available to the app.");
  if (!(err instanceof CognitoError)) return new AuthProblem("Something went wrong signing in. Try again.");
  const { code, detail } = err;
  if (code === "network" || code === "timeout") return new AuthProblem("Can't reach the sign-in service. Check your internet connection and try again.");
  if (code === "LimitExceededException" || code === "TooManyRequestsException" || code === "TooManyFailedAttemptsException" || /attempts exceeded/i.test(detail)) return new AuthProblem("Too many tries. Wait a few minutes, then try again.");
  if (code === "CodeMismatchException") return new AuthProblem("That code isn't right. Check the latest email we sent and try again.");
  if (code === "ExpiredCodeException") return new AuthProblem("That code has expired. Send a new one.");
  if (code === "InvalidPasswordException") return new AuthProblem(/previously|history/i.test(detail) ? "Choose a password you haven't used before." : "Choose a password of at least 12 characters, with upper and lower case letters, a number and a symbol.");
  if (code === "UsernameExistsException") return new AuthProblem("There's already an account with this email. Sign in, or reset its password.");
  // The pre sign-up trigger's refusal of the email (backend/src/lib/emailCheck.ts), by the code it names.
  if (code === "UserLambdaValidationException") return new AuthProblem(signUpRefusal(detail));
  // An account made before sign-ups were confirmed at once, whose emailed code was never entered.
  if (code === "UserNotConfirmedException") return new AuthProblem("This account's sign-up was never finished. Contact support to finish it.");
  if (code === "CodeDeliveryFailureException") return new AuthProblem("The code couldn't be emailed. Try again in a few minutes.");
  if (code === "NotAuthorizedException" && /session is expired|invalid session/i.test(detail)) return new AuthProblem("That took too long. Start again.");
  if (code === "NotAuthorizedException" && /disabled/i.test(detail)) return new AuthProblem("This account is turned off. Contact support.");
  if ((code === "NotAuthorizedException" || code === "UserNotFoundException") && during === "sign-in") return new AuthProblem("That email and password don't match an account.");
  if (code === "NotAuthorizedException" && during === "confirm") return new AuthProblem("That password isn't right.");
  if (code === "InvalidParameterException" && /email/i.test(detail)) return new AuthProblem("Enter a valid email address.");
  if (code === "InternalErrorException" || /^http-5/.test(code) || code === "invalid-response") return new AuthProblem("The sign-in service had a problem. Try again in a moment.");
  return new AuthProblem(`That didn't work (${code}). Try again.`);
}
