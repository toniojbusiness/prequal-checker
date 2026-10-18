import type { APIGatewayProxyEventV2WithJWTAuthorizer } from "aws-lambda";
import { checkedAccount } from "../lib/accountCheck.ts";
import { type Accounts, accountsFromEnvironment } from "../lib/accounts.ts";
import { json, route, timestamp } from "../lib/http.ts";
import { expiry, LIMITS, newTicket, TICKET_SECONDS } from "../lib/phones.ts";
import { overLimit, phoneDeps, type PhoneRouteOptions } from "../lib/phoneRoutes.ts";

/**
 * POST /phone/relay/ticket (docs/api-contract.md), as POST /phone/pairing is checked: a ticket this
 * computer connects to the relay with, for TICKET_SECONDS, once: the relay's address with it. A
 * WebSocket can't send the access token, so the token proves who asks here, and the ticket (whose
 * SHA-256 alone is kept) at the relay's $connect. 409 no_phones where the computer has no phone
 * paired (it has nothing to listen for), 429 past LIMITS.ticket an hour.
 */
export function relayTicketHandler(accounts: () => Accounts, options: PhoneRouteOptions = {}) {
  const { now, phones, relayUrl, log } = phoneDeps(options);
  return route<APIGatewayProxyEventV2WithJWTAuthorizer>(
    checkedAccount(
      accounts,
      async ({ caller }) => {
        const at = now();
        const table = phones();
        const installationId = caller.installationId as string;
        const { pairs } = await table.record(caller.userId, at);
        if (!pairs.some((pair) => pair.installationId === installationId)) return json(409, { error: "no_phones", message: "This computer has no phone paired" });
        const refused = await overLimit(table, caller.userId, `ticket:${installationId}`, LIMITS.ticket, at);
        if (refused) return refused;
        const { token, hash } = newTicket();
        const expiresAt = expiry(at, TICKET_SECONDS);
        await table.ticket(hash, { userId: caller.userId, side: "computer", installationId, expiresAt });
        return json(201, { relay: { url: `${relayUrl()}?ticket=${token}`, expiresAt: timestamp(new Date(expiresAt * 1000)) } });
      },
      { session: false, now },
    ),
    log,
  );
}

export const handler = relayTicketHandler(accountsFromEnvironment);
