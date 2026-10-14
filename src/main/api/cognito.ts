/**
 * The Cognito user pool's API, as the app calls it (docs/aws-architecture.md, "Signing in"): JSON
 * over HTTPS to cognito-idp.<region>.amazonaws.com, from the main process. These calls are the app
 * client's own and take no AWS credentials: the client is public, with no secret. Nothing here logs,
 * and no error holds a password, a code or a token.
 */

/**
 * How a call failed: Cognito's own exception name ("NotAuthorizedException", "CodeMismatchException", ...),
 * or "network" (no connection), "timeout", or "invalid-response" (an answer that isn't Cognito's).
 */
export class CognitoError extends Error {
  constructor(
    readonly code: string,
    message: string,
    /** Cognito's own words for it, which can say more than its name ("Password attempts exceeded"). */
    readonly detail = "",
  ) {
    super(message);
    this.name = "CognitoError";
  }
}

/** Where a code was sent, as Cognito masks it: "s***@e***". */
export interface CodeDelivery {
  Destination?: string;
  DeliveryMedium?: string;
}

/** A sign-in's tokens, and the device Cognito made for it the first time it signs in there. */
export interface AuthenticationResult {
  AccessToken: string;
  IdToken: string;
  /** Not given again when a refresh token is used. */
  RefreshToken?: string;
  ExpiresIn: number;
  NewDeviceMetadata?: { DeviceKey: string; DeviceGroupKey: string };
}

/** InitiateAuth's and RespondToAuthChallenge's answer: the tokens, or the next challenge. */
export interface AuthAnswer {
  AuthenticationResult?: AuthenticationResult;
  ChallengeName?: string;
  ChallengeParameters?: Record<string, string>;
  Session?: string;
}

export interface CognitoOptions {
  region: string;
  /** The desktop app's app client. */
  clientId: string;
  /** The user pool's API, cognito-idp.<region>.amazonaws.com by default: a test's stand-in in tests. */
  endpoint?: string;
  /** How long a call may take, ms (15 s by default). */
  timeoutMs?: number;
  userAgent?: string;
  fetch?: typeof fetch;
}

export class Cognito {
  readonly endpoint: string;

  constructor(private readonly options: CognitoOptions) {
    this.endpoint = options.endpoint ?? `https://cognito-idp.${options.region}.amazonaws.com/`;
  }

  /** Makes an account; Cognito emails its code, as the account is unconfirmed until ConfirmSignUp. */
  signUp(email: string, password: string): Promise<{ UserConfirmed: boolean; UserSub: string; CodeDeliveryDetails?: CodeDelivery }> {
    return this.call("SignUp", { Username: email, Password: password, UserAttributes: [{ Name: "email", Value: email }] });
  }

  async confirmSignUp(email: string, code: string): Promise<void> {
    await this.call("ConfirmSignUp", { Username: email, ConfirmationCode: code });
  }

  resendConfirmationCode(email: string): Promise<{ CodeDeliveryDetails?: CodeDelivery }> {
    return this.call("ResendConfirmationCode", { Username: email });
  }

  /** Starts an SRP sign-in, with the device's key when this computer is a remembered device. */
  initiateSrp(email: string, srpA: string, deviceKey?: string): Promise<AuthAnswer> {
    return this.call("InitiateAuth", { AuthFlow: "USER_SRP_AUTH", AuthParameters: { USERNAME: email, SRP_A: srpA, ...(deviceKey ? { DEVICE_KEY: deviceKey } : {}) } });
  }

  /** New access and ID tokens for a refresh token, which a remembered device's is bound to. */
  refresh(refreshToken: string, deviceKey?: string): Promise<AuthAnswer> {
    return this.call("InitiateAuth", { AuthFlow: "REFRESH_TOKEN_AUTH", AuthParameters: { REFRESH_TOKEN: refreshToken, ...(deviceKey ? { DEVICE_KEY: deviceKey } : {}) } });
  }

  respond(challenge: string, responses: Record<string, string>, session?: string): Promise<AuthAnswer> {
    return this.call("RespondToAuthChallenge", { ChallengeName: challenge, ChallengeResponses: responses, ...(session ? { Session: session } : {}) });
  }

  /** Remembers the device a sign-in was given, with the verifier its own secret is checked against from then on. */
  confirmDevice(accessToken: string, deviceKey: string, verifierConfig: { Salt: string; PasswordVerifier: string }, deviceName: string): Promise<{ UserConfirmationNecessary?: boolean }> {
    return this.call("ConfirmDevice", { AccessToken: accessToken, DeviceKey: deviceKey, DeviceSecretVerifierConfig: verifierConfig, DeviceName: deviceName });
  }

  async rememberDevice(accessToken: string, deviceKey: string): Promise<void> {
    await this.call("UpdateDeviceStatus", { AccessToken: accessToken, DeviceKey: deviceKey, DeviceRememberedStatus: "remembered" });
  }

  /** Emails a code for choosing a new password (to an account's verified email; for none, nothing, though it answers the same). */
  forgotPassword(email: string): Promise<{ CodeDeliveryDetails?: CodeDelivery }> {
    return this.call("ForgotPassword", { Username: email });
  }

  async confirmForgotPassword(email: string, code: string, password: string): Promise<void> {
    await this.call("ConfirmForgotPassword", { Username: email, ConfirmationCode: code, Password: password });
  }

  /** Ends a sign-in: the refresh token, and the access tokens it gave, are revoked. */
  async revokeToken(refreshToken: string): Promise<void> {
    await this.call("RevokeToken", { Token: refreshToken });
  }

  private async call<T>(operation: string, body: Record<string, unknown>): Promise<T> {
    const timeoutMs = this.options.timeoutMs ?? 15_000;
    const signal = AbortSignal.timeout(timeoutMs);
    const headers: Record<string, string> = { "content-type": "application/x-amz-json-1.1", "x-amz-target": `AWSCognitoIdentityProviderService.${operation}` };
    if (this.options.userAgent) headers["user-agent"] = this.options.userAgent;
    let response: Response;
    let text: string;
    try {
      response = await (this.options.fetch ?? fetch)(this.endpoint, { method: "POST", headers, body: JSON.stringify({ ClientId: this.options.clientId, ...body }), signal, redirect: "error" });
      text = await response.text();
    } catch {
      if (signal.aborted) throw new CognitoError("timeout", `Cognito's ${operation} had no answer in ${timeoutMs / 1000} s`);
      throw new CognitoError("network", `Cognito's ${operation} couldn't be reached`);
    }
    let answer: Record<string, unknown> = {};
    try {
      answer = text ? (JSON.parse(text) as Record<string, unknown>) : {};
    } catch {
      throw new CognitoError("invalid-response", `Cognito's ${operation} answered ${response.status} with something that isn't JSON`);
    }
    if (!response.ok) {
      const type = String(answer.__type ?? response.headers.get("x-amzn-errortype") ?? `http-${response.status}`);
      // "com.amazonaws...#NotAuthorizedException" or "NotAuthorizedException:http://...": the name alone.
      const code = type.replace(/^.*#/, "").replace(/:.*$/, "");
      const detail = typeof answer.message === "string" ? answer.message : typeof answer.Message === "string" ? answer.Message : "";
      throw new CognitoError(code, `Cognito's ${operation} answered ${code}`, detail);
    }
    return answer as T;
  }
}
