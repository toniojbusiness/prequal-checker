import type { APIGatewayProxyEventV2WithJWTAuthorizer } from "aws-lambda";
import { checkedAccount } from "../lib/accountCheck.ts";
import { type AccountRecord, type Accounts, accountsFromEnvironment, type DeviceItem } from "../lib/accounts.ts";
import type { Caller } from "../lib/caller.ts";
import { deviceDeps, type DeviceRouteOptions, forget, notSent, settled } from "../lib/deviceRoutes.ts";
import { CODE_ATTEMPTS, codeItem, codeMatches, codeState, deviceDetails, deviceOf, deviceView, maskedEmail, newCode, nextCodeAt, recentCodes, removed, standingOf } from "../lib/devices.ts";
import { json, jsonBody, type Response, route, timestamp } from "../lib/http.ts";
import type { Limits } from "../lib/plans.ts";

/**
 * POST /devices/register (docs/api-contract.md), behind the account checks: makes the asking
 * installation one of the account's devices, within the plan's limit (one transaction, the limit
 * its condition), each new one PENDING until the code emailed to the account is entered here
 * (`code`); then ACTIVE, bound to the Cognito device of the sign-in that entered it. Registering an
 * active device again only says it was seen. Without a code, a pending device's code still open is
 * kept (`resend` sends another), within RESEND_SECONDS and CODES_PER_DAY. A code SES refuses is
 * taken back (503 code_not_sent, with why), and counts against neither.
 */
export function registerHandler(accounts: () => Accounts, options: DeviceRouteOptions = {}) {
  const { now, secret, mailer, users, log } = deviceDeps(options);
  return route<APIGatewayProxyEventV2WithJWTAuthorizer>(
    checkedAccount(
      accounts,
      async ({ event, caller, record, limits }) => {
        const body = jsonBody(event);
        const details = deviceDetails(body);
        const code = body?.code;
        if (!details || (code !== undefined && (typeof code !== "string" || !/^\d{6}$/.test(code))) || (body?.resend !== undefined && typeof body.resend !== "boolean")) {
          return json(400, { error: "bad_request", message: 'The body is {"platform", "appVersion", "label"?, "code"?: "<6 digits>", "resend"?: true}' });
        }
        if (!caller.installationId) return json(400, { error: "bad_request", message: "X-Installation-Id is the installation's id" });
        if (!caller.deviceKey) return json(400, { error: "bad_request", message: "This sign-in isn't bound to a Cognito device: sign in again" });
        const ask: Ask = { caller: caller as Ask["caller"], details, code, resend: body?.resend === true, limits: await limits() };
        const table = accounts();
        return settled((round) => (round === 0 ? Promise.resolve(record) : table.record(caller.userId)).then((current) => registerOnce(table, current, ask)));
      },
      { device: "any", now },
    ),
  );

  async function registerOnce(table: Accounts, record: AccountRecord, { caller, details, code, resend, limits }: Ask): Promise<Response | "conflict"> {
    const at = now();
    const stamp = timestamp(at);
    const { userId, installationId } = caller;
    const standing = standingOf(record, caller);
    const device = deviceOf(record, installationId);
    const kept = record.codes.find((item) => item.installationId === installationId);

    if (standing === "REMOVED") return removed();
    if (standing === "ACTIVE" && device) {
      if ((await table.touchDevice(userId, installationId, { cognitoDeviceKey: caller.deviceKey, at: stamp, details })) === "conflict") return "conflict";
      return json(200, { device: deviceView({ ...device, ...details, lastSeenAt: stamp }) });
    }

    if (code !== undefined) {
      // The code entered for this installation, which only a pending one has.
      const state = device ? codeState(kept, at) : "none";
      if (!device || !kept || state === "none" || state === "expired") return json(410, { error: "code_expired", message: "Register again for a new code" });
      if (state === "exhausted") return json(429, { error: "code_attempts_exceeded", message: "Register again for a new code" });
      if (!codeMatches(await secret(), userId, kept, code)) {
        if ((await table.countAttempt(userId, installationId, kept.attempts)) === "conflict") return "conflict";
        log.info("device code wrong", { attemptsLeft: CODE_ATTEMPTS - kept.attempts - 1 });
        return json(400, { error: "code_invalid", attemptsLeft: CODE_ATTEMPTS - kept.attempts - 1 });
      }
      const from = { status: device.status === "ACTIVE" ? ("ACTIVE" as const) : ("PENDING" as const), cognitoDeviceKey: device.cognitoDeviceKey ?? null };
      const verified = await table.verifyDevice(userId, { installationId, from, cognitoDeviceKey: caller.deviceKey, codeHash: kept.codeHash, attempts: kept.attempts, at: stamp, details });
      if (verified === "conflict") return "conflict";
      // The sign-in it was bound to before, if another (one this replaces), can't refresh from now on.
      if (from.cognitoDeviceKey && from.cognitoDeviceKey !== caller.deviceKey) await forget(users, caller.username, from.cognitoDeviceKey, log);
      log.info("device verified", { replaced: from.status === "ACTIVE" });
      return json(200, { device: deviceView({ ...device, ...details, status: "ACTIVE", cognitoDeviceKey: caller.deviceKey, verifiedAt: stamp, lastSeenAt: stamp }) });
    }

    // Waiting on a code that is still open: it stands, unless another is asked for.
    if (device && standing === "PENDING" && kept && !resend && codeState(kept, at) === "open") return pending(installationId, kept.sentTo, kept.expiresAt);

    if (standing === "UNREGISTERED" && limits.maxDevices !== null && (record.account?.activeDevices ?? 0) >= limits.maxDevices) {
      log.info("device limit reached", { maxDevices: limits.maxDevices });
      return json(409, { error: "device_limit_reached", maxDevices: limits.maxDevices });
    }
    const wait = nextCodeAt(record, installationId, at);
    if (wait) return json(429, { error: "code_rate_limited", retryAt: wait });
    const email = await users.verifiedEmail(caller.username);
    if (!email) return json(403, { error: "email_unverified", message: "The account's email isn't verified" });

    const sent = newCode();
    const item = codeItem(await secret(), userId, installationId, sent, maskedEmail(email), at);
    const version = Number(record.account?.version ?? 0);
    const sends = [...recentCodes(record.account, at), stamp];
    const written =
      standing === "UNREGISTERED"
        ? await table.registerDevice(userId, {
            version,
            device: { installationId, status: "PENDING", ...details, registeredAt: stamp, lastSeenAt: stamp, cognitoDeviceKey: caller.deviceKey } satisfies DeviceItem,
            was: device ? "REMOVED" : null,
            maxDevices: limits.maxDevices,
            code: item,
            recentCodes: sends,
          })
        : await table.sendCode(userId, { version, status: device?.status === "ACTIVE" ? "ACTIVE" : "PENDING", code: item, recentCodes: sends });
    if (written === "conflict") return "conflict";
    try {
      await mailer.sendDeviceCode(email, sent, details.platform);
    } catch (err) {
      return notSent(table, log, err, { userId, version: version + 1, installationId, codeHash: item.codeHash, recentCodes: recentCodes(record.account, at) });
    }
    log.info("device code sent", { newDevice: standing === "UNREGISTERED", replacing: device?.status === "ACTIVE" });
    return pending(installationId, item.sentTo, item.expiresAt);
  }
}

/** What a registration asks for, checked. */
interface Ask {
  caller: Caller & { installationId: string; deviceKey: string };
  details: NonNullable<ReturnType<typeof deviceDetails>>;
  code: string | undefined;
  resend: boolean;
  limits: Limits;
}

/** 202: the device waits on the code emailed to `sentTo`, open until `expiresAt` (seconds since 1970). */
function pending(installationId: string, sentTo: string | undefined, expiresAt: number): Response {
  return json(202, { device: { installationId, status: "PENDING" }, ...(sentTo ? { codeSentTo: sentTo } : {}), codeExpiresAt: timestamp(new Date(expiresAt * 1000)) });
}

export const handler = registerHandler(accountsFromEnvironment);
