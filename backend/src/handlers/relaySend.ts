import type { APIGatewayProxyEventV2WithJWTAuthorizer } from "aws-lambda";
import { checkedAccount } from "../lib/accountCheck.ts";
import { type Accounts, accountsFromEnvironment } from "../lib/accounts.ts";
import { json, jsonBody, route } from "../lib/http.ts";
import { BOX, connectionsOf, LIMITS } from "../lib/phones.ts";
import { overLimit, phoneDeps, type PhoneRouteOptions } from "../lib/phoneRoutes.ts";
import { broadcast } from "../lib/relay.ts";

/**
 * POST /phone/relay/send {pairId, box} (docs/api-contract.md), as POST /phone/pairing is checked:
 * a message this computer sealed for one of its paired phones, sent on down that phone's
 * connections to the relay at once, and never kept. The backend can't open it (the pair's keys never
 * reach it); it reads only whose it is. How many connections it reached: none where the phone isn't
 * connected now, which the computer takes in its stride. 404 not_paired where this computer has no
 * such pair, 429 past LIMITS.send a minute.
 */
export function relaySendHandler(accounts: () => Accounts, options: PhoneRouteOptions = {}) {
  const { now, phones, relay, log } = phoneDeps(options);
  return route<APIGatewayProxyEventV2WithJWTAuthorizer>(
    checkedAccount(
      accounts,
      async ({ event, caller }) => {
        const { pairId, box } = jsonBody(event) ?? {};
        if (typeof pairId !== "string" || !/^[A-Za-z0-9_-]{22}$/.test(pairId) || typeof box !== "string" || !BOX.test(box)) {
          return json(400, { error: "bad_request", message: 'The body is {"pairId": "<the pair\'s id>", "box": "<the sealed message, base64url>"}' });
        }
        const at = now();
        const table = phones();
        const record = await table.record(caller.userId, at);
        const pair = record.pairs.find((p) => p.pairId === pairId && p.installationId === caller.installationId);
        if (!pair) return json(404, { error: "not_paired", message: "This computer has no such phone paired" });
        const refused = await overLimit(table, caller.userId, `send:${pairId}:computer`, LIMITS.send, at);
        if (refused) return refused;
        const delivered = await broadcast(relay(), table, caller.userId, connectionsOf(record, pair).phone, { type: "box", pairId, box }, log);
        return json(200, { delivered });
      },
      { session: false, now },
    ),
    log,
  );
}

export const handler = relaySendHandler(accountsFromEnvironment);
