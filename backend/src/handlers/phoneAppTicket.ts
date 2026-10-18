import type { APIGatewayProxyEventV2WithJWTAuthorizer } from "aws-lambda";
import { type Accounts, accountsFromEnvironment } from "../lib/accounts.ts";
import { json, route, timestamp } from "../lib/http.ts";
import { connectionsOf, expiry, LIMITS, newTicket, pairView, TICKET_SECONDS } from "../lib/phones.ts";
import { checkedPhone, overLimit, phoneDeps, type PhoneRouteOptions } from "../lib/phoneRoutes.ts";

/**
 * POST /phone/app/ticket (docs/api-contract.md), as GET /phone/app/pairing is checked: the phone's
 * pair (which computer, since when, and whether it is connected now), and a ticket the phone connects
 * to the relay with, as POST /phone/relay/ticket's. The phone app asks as it opens, and again as it
 * reconnects. 404 not_paired where its sign-in has no pair (it was undone, or not finished yet).
 */
export function appTicketHandler(accounts: () => Accounts, options: PhoneRouteOptions = {}) {
  const { now, phones, relayUrl, log } = phoneDeps(options);
  return route<APIGatewayProxyEventV2WithJWTAuthorizer>(
    checkedPhone(
      accounts,
      phones,
      async ({ caller, phone, pair, now: at }) => {
        if (!pair) return json(404, { error: "not_paired", message: "This phone isn't paired with a computer" });
        const table = phones();
        const refused = await overLimit(table, caller.userId, `ticket:${pair.pairId}`, LIMITS.ticket, at);
        if (refused) return refused;
        const { token, hash } = newTicket();
        const expiresAt = expiry(at, TICKET_SECONDS);
        await table.ticket(hash, { userId: caller.userId, side: "phone", pairId: pair.pairId, expiresAt });
        return json(201, {
          pair: pairView(pair, "phone", connectionsOf(phone, pair).computer.length > 0),
          relay: { url: `${relayUrl()}?ticket=${token}`, expiresAt: timestamp(new Date(expiresAt * 1000)) },
        });
      },
      now,
    ),
    log,
    null,
  );
}

export const handler = appTicketHandler(accountsFromEnvironment);
