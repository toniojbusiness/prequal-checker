import type { APIGatewayProxyEventV2WithJWTAuthorizer } from "aws-lambda";
import { checkedAccount } from "../lib/accountCheck.ts";
import { type AccountRecord, type Accounts, accountsFromEnvironment } from "../lib/accounts.ts";
import type { Caller } from "../lib/caller.ts";
import { deviceDeps, type DeviceRouteOptions, settled } from "../lib/deviceRoutes.ts";
import { json, jsonBody, type Response, route, timestamp } from "../lib/http.ts";
import { heldLease, holder, leaseFor, leaseView, ownLease, severalSessions, sessionState, takenOver, takenOverFrom } from "../lib/session.ts";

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
 * Or `takeOver`, asked for by the user on this computer: the session moves here at once, and the
 * lease records whom it was taken from and when; the computer that had it is told at its next
 * request. Being signed in on one of the account's active devices is what allows it.
 *
 * On OneProfile Business each computer holds a session of its own, all at once (severalSessions):
 * every ask is answered with this installation's own, renewed as it asks again, and nothing is
 * written, as no other computer's can be in its way.
 */
export function leaseHandler(accounts: () => Accounts, options: DeviceRouteOptions = {}) {
  const { now, log } = deviceDeps(options);
  return route<APIGatewayProxyEventV2WithJWTAuthorizer>(
    checkedAccount(
      accounts,
      async ({ event, caller, record, status }) => {
        const body = jsonBody(event) ?? (event.body ? undefined : {});
        const sessionId = body?.sessionId;
        if (!body || (sessionId !== undefined && (typeof sessionId !== "string" || !SESSION_ID.test(sessionId))) || (body.takeOver !== undefined && typeof body.takeOver !== "boolean")) {
          return json(400, { error: "bad_request", message: 'The body is {"sessionId"?}, or {"takeOver": true}' });
        }
        if (severalSessions(status)) return json(200, leaseView(ownLease(caller.installationId as string, sessionId as string | undefined, now())));
        const ask: Ask = { caller: caller as Ask["caller"], sessionId: sessionId as string | undefined, takeOver: body.takeOver === true };
        const table = accounts();
        return settled((round) => (round === 0 ? Promise.resolve(record) : table.record(caller.userId)).then((current) => leaseOnce(table, current, ask)));
      },
      { session: false, now },
    ),
  );

  async function leaseOnce(table: Accounts, record: AccountRecord, { caller, sessionId, takeOver }: Ask): Promise<Response | "conflict"> {
    const at = now();
    const stamp = timestamp(at);
    const { userId, installationId } = caller;
    const state = sessionState(record, caller, at);

    // Held here, or by none: taken or renewed.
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

    const lease = { ...leaseFor(record, installationId, at), takenOverFrom: held.installationId, takenOverAt: stamp };
    if ((await table.takeOver(userId, { lease, fromSessionId: held.sessionId, now: stamp })) === "conflict") return "conflict";
    log.info("session taken over");
    return json(200, leaseView(lease));
  }
}

/** What a lease request asks for, checked. */
interface Ask {
  caller: Caller & { installationId: string };
  sessionId: string | undefined;
  takeOver: boolean;
}

export const handler = leaseHandler(accountsFromEnvironment);
