import type { APIGatewayProxyEventV2WithJWTAuthorizer } from "aws-lambda";
import { checkedAccount } from "../lib/accountCheck.ts";
import { type Accounts, accountsFromEnvironment } from "../lib/accounts.ts";
import { json, route } from "../lib/http.ts";
import { connectionsOf } from "../lib/phones.ts";
import { pairIdParameter, phoneDeps, type PhoneRouteOptions } from "../lib/phoneRoutes.ts";
import { broadcast } from "../lib/relay.ts";

/**
 * DELETE /phone/pairs/{pairId} (docs/api-contract.md), as POST /phone/pairing is checked: a phone
 * unpaired from this computer. The pair is deleted, its phone told down its connections (which it
 * answers by forgetting the pair's keys), and those connections closed. 404 not_paired where this
 * computer has no such pair.
 */
export function pairsRemoveHandler(accounts: () => Accounts, options: PhoneRouteOptions = {}) {
  const { now, phones, relay, log } = phoneDeps(options);
  return route<APIGatewayProxyEventV2WithJWTAuthorizer>(
    checkedAccount(
      accounts,
      async ({ event, caller }) => {
        const pairId = pairIdParameter(event.pathParameters?.pairId);
        if (!pairId) return json(400, { error: "bad_request", message: "The path names a pair: /phone/pairs/<its id>" });
        const table = phones();
        const record = await table.record(caller.userId, now());
        const pair = record.pairs.find((p) => p.pairId === pairId && p.installationId === caller.installationId);
        if (!pair) return json(404, { error: "not_paired", message: "This computer has no such phone paired" });
        await table.unpair(caller.userId, pairId);
        const { phone } = connectionsOf(record, pair);
        await broadcast(relay(), table, caller.userId, phone, { type: "unpaired", pairId }, log);
        await Promise.all(phone.map(async ({ connectionId }) => {
          await relay().close(connectionId).catch(() => undefined);
          await Promise.all([table.disconnect(caller.userId, connectionId), table.dropPointer(connectionId)]);
        }));
        log.info("phone unpaired", { by: "computer" });
        return json(200, { removed: true });
      },
      { session: false, now },
    ),
    log,
  );
}

export const handler = pairsRemoveHandler(accountsFromEnvironment);
