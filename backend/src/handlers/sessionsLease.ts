import type { APIGatewayProxyEventV2WithJWTAuthorizer } from "aws-lambda";
import { checkedAccount } from "../lib/accountCheck.ts";
import { type AccountRecord, type Accounts, accountsFromEnvironment } from "../lib/accounts.ts";
import type { Caller } from "../lib/caller.ts";
import { deviceDeps, type DeviceRouteOptions, settled } from "../lib/deviceRoutes.ts";
import { CODE_ATTEMPTS, codeItem, codeMatches, codeState, deviceOf, maskedEmail, newCode, nextCodeAt, recentCodes } from "../lib/devices.ts";
import { json, jsonBody, type Response, route, timestamp } from "../lib/http.ts";
import { heldLease, holder, leaseFor, leaseView, sessionState, takenOver, takenOverFrom } from "../lib/session.ts";

/** A session's id, as leaseFor makes them: a random UUID. */
const SESSION_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

/**
 * POST /sessions/lease (docs/api-contract.md), behind the account checks, from an active device:
 * the account's one session at a time. Takes the session when none holds it, or renews it for the
 * installation that does, whichever of its processes asks (access pattern 8: one conditional put,
 * which every renewal from that installation passes). Held by another computer: 409 session_in_use
 * (or 410 session_lost, renewing one that ran out and was taken; or 409 session_taken_over, where
 * that computer took it from this one), each saying which computer and when it was last seen.
 *
 * Or `takeOver`: the account is emailed a code (as a new device's is: kept as its HMAC, 10 minutes,
 * 5 tries, once a minute an installation and 10 a day an account), and with it (`code`) the session
 * moves here at once; the computer that had it is told at its next request.
 */
export function leaseHandler(accounts: () => Accounts, options: DeviceRouteOptions = {}) {
  const { now, secret, mailer, users, log } = deviceDeps(options);
  return route<APIGatewayProxyEventV2WithJWTAuthorizer>(
    checkedAccount(
      accounts,
      async ({ event, caller, record }) => {
        const body = jsonBody(event) ?? (event.body ? undefined : {});
        const sessionId = body?.sessionId;
        const code = body?.code;
        if (
          !body ||
          (sessionId !== undefined && (typeof sessionId !== "string" || !SESSION_ID.test(sessionId))) ||
          (body.takeOver !== undefined && typeof body.takeOver !== "boolean") ||
          (code !== undefined && (typeof code !== "string" || !/^\d{6}$/.test(code) || body.takeOver !== true)) ||
          (body.resend !== undefined && (typeof body.resend !== "boolean" || body.takeOver !== true))
        ) {
          return json(400, { error: "bad_request", message: 'The body is {"sessionId"?}, or {"takeOver": true, "code"?: "<6 digits>", "resend"?: true}' });
        }
        const ask: Ask = { caller: caller as Ask["caller"], sessionId: sessionId as string | undefined, takeOver: body.takeOver === true, code: code as string | undefined, resend: body.resend === true };
        const table = accounts();
        return settled((round) => (round === 0 ? Promise.resolve(record) : table.record(caller.userId)).then((current) => leaseOnce(table, current, ask)));
      },
      { session: false, now },
    ),
  );

  async function leaseOnce(table: Accounts, record: AccountRecord, { caller, sessionId, takeOver, code, resend }: Ask): Promise<Response | "conflict"> {
    const at = now();
    const stamp = timestamp(at);
    const { userId, installationId } = caller;
    const state = sessionState(record, caller, at);

    // Held here, or by none: taken or renewed, with no code needed.
    if (state !== "HELD_ELSEWHERE") {
      const lease = leaseFor(record, installationId, at);
      if ((await table.putLease(userId, lease, stamp)) === "conflict") return "conflict";
      if (state === "NONE") log.info("session taken", { renewing: !!sessionId });
      return json(200, leaseView(lease));
    }

    const held = heldLease(record, at)!;
    if (!takeOver) {
      if (takenOverFrom(record, caller, at)) return takenOver(record, held);
      // A renewal of a lease that ran out, which another computer then took.
      if (sessionId) return json(410, { error: "session_lost", heldBy: holder(record, held), message: "The session ran out here and another computer took it" });
      return json(409, { error: "session_in_use", heldBy: holder(record, held), message: "OneProfile is in use on another computer" });
    }

    const kept = record.takeovers.find((item) => item.installationId === installationId);
    if (code !== undefined) {
      const open = codeState(kept, at);
      if (!kept || open === "none" || open === "expired") return json(410, { error: "code_expired", message: "Ask for a new code" });
      if (open === "exhausted") return json(429, { error: "code_attempts_exceeded", message: "Ask for a new code" });
      if (!codeMatches(await secret(), userId, kept, code, "takeover")) {
        if ((await table.countAttempt(userId, installationId, kept.attempts, "takeover")) === "conflict") return "conflict";
        log.info("takeover code wrong", { attemptsLeft: CODE_ATTEMPTS - kept.attempts - 1 });
        return json(400, { error: "code_invalid", attemptsLeft: CODE_ATTEMPTS - kept.attempts - 1 });
      }
      const lease = { ...leaseFor(record, installationId, at), takenOverFrom: held.installationId, takenOverAt: stamp };
      if ((await table.takeOver(userId, { lease, fromSessionId: held.sessionId, now: stamp, codeHash: kept.codeHash, attempts: kept.attempts })) === "conflict") return "conflict";
      log.info("session taken over");
      return json(200, leaseView(lease));
    }

    // Asked again with its code still open: it stands, unless another is asked for.
    if (kept && !resend && codeState(kept, at) === "open") return pending(kept.sentTo, kept.expiresAt, holder(record, held));
    const wait = nextCodeAt(record, installationId, at);
    if (wait) return json(429, { error: "code_rate_limited", retryAt: wait });
    const email = await users.verifiedEmail(caller.username);
    if (!email) return json(403, { error: "email_unverified", message: "The account's email isn't verified" });
    const sent = newCode();
    const item = codeItem(await secret(), userId, installationId, sent, maskedEmail(email), at, "takeover");
    const version = Number(record.account?.version ?? 0);
    if ((await table.sendTakeoverCode(userId, { version, code: item, recentCodes: [...recentCodes(record.account, at), stamp] })) === "conflict") return "conflict";
    try {
      await mailer.sendTakeoverCode(email, sent, deviceOf(record, installationId)?.platform);
    } catch (err) {
      log.error("takeover code not sent", { error: err instanceof Error ? `${err.name}: ${err.message}` : String(err) });
      return json(503, { error: "code_not_sent", message: "The code couldn't be emailed: try again in a minute" });
    }
    log.info("takeover code sent");
    return pending(item.sentTo, item.expiresAt, holder(record, held));
  }
}

/** What a lease request asks for, checked. */
interface Ask {
  caller: Caller & { installationId: string };
  sessionId: string | undefined;
  takeOver: boolean;
  code: string | undefined;
  resend: boolean;
}

/** 202: the takeover waits on the code emailed to `sentTo`, open until `expiresAt` (seconds since 1970); `heldBy` has the session meanwhile. */
function pending(sentTo: string | undefined, expiresAt: number, heldBy: ReturnType<typeof holder>): Response {
  return json(202, { takeOver: { ...(sentTo ? { codeSentTo: sentTo } : {}), codeExpiresAt: timestamp(new Date(expiresAt * 1000)) }, heldBy });
}

export const handler = leaseHandler(accountsFromEnvironment);
