import type { APIGatewayProxyEventV2WithJWTAuthorizer } from "aws-lambda";
import { type Accounts, accountsFromEnvironment } from "../lib/accounts.ts";
import { json, jsonBody, route } from "../lib/http.ts";
import { BOX, connectionsOf, LIMITS } from "../lib/phones.ts";
import { checkedPhone, overLimit, phoneDeps, type PhoneRouteOptions } from "../lib/phoneRoutes.ts";
import { broadcast } from "../lib/relay.ts";

/**
 * POST /phone/app/send {box} (docs/api-contract.md), as GET /phone/app/pairing is checked: a
 * message the phone sealed for its computer (a command, or an answer to what a run waits on), sent
 * on down the computer's connections to the relay at once and never kept, as POST /phone/relay/send
 * sends the computer's. How many connections it reached: none where the computer isn't connected.
 * 404 not_paired where the phone's sign-in has no pair, 429 past LIMITS.send a minute.
 */
export function appSendHandler(accounts: () => Accounts, options: PhoneRouteOptions = {}) {
  const { now, phones, relay, log } = phoneDeps(options);
  return route<APIGatewayProxyEventV2WithJWTAuthorizer>(
    checkedPhone(
      accounts,
      phones,
      async ({ event, caller, phone, pair, now: at }) => {
        const { box } = jsonBody(event) ?? {};
        if (typeof box !== "string" || !BOX.test(box)) return json(400, { error: "bad_request", message: 'The body is {"box": "<the sealed message, base64url>"}' });
        if (!pair) return json(404, { error: "not_paired", message: "This phone isn't paired with a computer" });
        const table = phones();
        const refused = await overLimit(table, caller.userId, `send:${pair.pairId}:phone`, LIMITS.send, at);
        if (refused) return refused;
        const delivered = await broadcast(relay(), table, caller.userId, connectionsOf(phone, pair).computer, { type: "box", pairId: pair.pairId, box }, log);
        return json(200, { delivered });
      },
      now,
    ),
    log,
    null,
  );
}

export const handler = appSendHandler(accountsFromEnvironment);
