import type { Accounts, CodeWithdrawal } from "./accounts.ts";
import { fingerprintSecret } from "./computers.ts";
import { type Mailer, mailerFromEnvironment, type SendFailure, sendFailure } from "./email.ts";
import { json, type Response } from "./http.ts";
import { log as defaultLog, type Log } from "./log.ts";
import { type Users, usersFromEnvironment } from "./users.ts";

/** What the device, session and profile routes are given: the clock, the backend's secret, the mailer and the user pool. Tests give their own. */
export interface DeviceRouteOptions {
  /** The server's clock. */
  now?: () => Date;
  /** The fingerprint secret (computers.ts), which codes are hashed and profiles keyed with. */
  secret?: () => Promise<string>;
  mailer?: Mailer;
  users?: Users;
  log?: Log;
}

/** `options` with the infrastructure's for what it doesn't give, each made only when first used. */
export function deviceDeps(options: DeviceRouteOptions) {
  return {
    now: options.now ?? (() => new Date()),
    secret: options.secret ?? (() => fingerprintSecret()),
    mailer: options.mailer ?? { sendDeviceCode: (to, code, platform) => mailerFromEnvironment().sendDeviceCode(to, code, platform), sendTakeoverCode: (to, code, platform) => mailerFromEnvironment().sendTakeoverCode(to, code, platform) },
    users: options.users ?? { verifiedEmail: (username) => usersFromEnvironment().verifiedEmail(username), forgetDevice: (username, key) => usersFromEnvironment().forgetDevice(username, key) },
    log: options.log ?? defaultLog,
  } satisfies Required<DeviceRouteOptions>;
}

/**
 * Forgets the Cognito device `deviceKey`, which ends the sign-in bound to it: its refresh token is
 * refused. A failure is logged, not answered: every protected route refuses that sign-in anyway
 * (403 device_removed, or device_pending on a device another sign-in replaced).
 */
export async function forget(users: Users, username: string, deviceKey: string, log: Log): Promise<void> {
  try {
    await users.forgetDevice(username, deviceKey);
  } catch (err) {
    log.error("cognito device not forgotten", { error: err instanceof Error ? `${err.name}: ${err.message}` : String(err) });
  }
}

/** Runs `attempt` until it answers, or a few times while what it decided on keeps changing under it (another request's write). */
export async function settled<T>(attempt: (round: number) => Promise<T | "conflict">): Promise<T> {
  for (let round = 0; round < 4; round++) {
    const outcome = await attempt(round);
    if (outcome !== "conflict") return outcome;
  }
  throw new Error("The account's items kept changing under the request");
}

/** What `503 code_not_sent` says of each SendFailure. */
const NOT_SENT: Record<SendFailure, string> = {
  address_unverified: "The code couldn't be emailed: this environment's email is in SES's sandbox, which sends only to addresses verified in it, and the account's isn't yet",
  busy: "The code couldn't be emailed: the email service is busy, try again in a few minutes",
  unavailable: "The code couldn't be emailed: try again in a few minutes",
};

/**
 * The answer to a code SES refused to send (`err`), a device's or a takeover's: `503 code_not_sent`
 * with why (`reason`), the code taken back first (`withdrawal`, accounts.ts' CodeWithdrawal), so a
 * code never sent counts against neither RESEND_SECONDS nor CODES_PER_DAY and leaves none to wait
 * on. Should taking it back fail too, the answer still says it wasn't sent: it merely counts.
 */
export async function notSent(table: Accounts, log: Log, err: unknown, { userId, ...withdrawal }: CodeWithdrawal & { userId: string }): Promise<Response> {
  const reason = sendFailure(err);
  const withdrawn = await table.withdrawCode(userId, withdrawal).catch(() => "failed" as const);
  log.error(`${withdrawal.kind === "takeover" ? "takeover" : "device"} code not sent`, { reason, withdrawn, error: err instanceof Error ? `${err.name}: ${err.message}` : String(err) });
  return json(503, { error: "code_not_sent", reason, message: NOT_SENT[reason] });
}
