import type { APIGatewayProxyEventV2WithJWTAuthorizer } from "aws-lambda";
import { type Accounts, accountsFromEnvironment } from "../lib/accounts.ts";
import { json, route } from "../lib/http.ts";
import { connectionsOf } from "../lib/phones.ts";
import { checkedPhone, phoneDeps, type PhoneRouteOptions } from "../lib/phoneRoutes.ts";
import { broadcast } from "../lib/relay.ts";

/**
 * DELETE /phone/app/pair (docs/api-contract.md), as GET /phone/app/pairing is checked: the phone
 * unpaired from its computer, from the phone. The pair is deleted, its computer told down its
 * connections (it forgets the pair's keys and the phone's notifications), and the phone's own
 * connections closed. 404 not_paired where this phone's sign-in has no pair.
 */
export function appUnpairHandler(accounts: () => Accounts, options: PhoneRouteOptions = {}) {
  const { now, phones, relay, log } = phoneDeps(options);
  return route<APIGatewayProxyEventV2WithJWTAuthorizer>(
    checkedPhone(
      accounts,
      phones,
      async ({ caller, phone, pair }) => {
        if (!pair) return json(404, { error: "not_paired", message: "This phone isn't paired with a computer" });
        const table = phones();
        await table.unpair(caller.userId, pair.pairId);
        const { computer, phone: own } = connectionsOf(phone, pair);
        await broadcast(relay(), table, caller.userId, computer, { type: "unpaired", pairId: pair.pairId }, log);
        await Promise.all(own.map(async ({ connectionId }) => {
          await relay().close(connectionId).catch(() => undefined);
          await Promise.all([table.disconnect(caller.userId, connectionId), table.dropPointer(connectionId)]);
        }));
        log.info("phone unpaired", { by: "phone" });
        return json(200, { removed: true });
      },
      now,
    ),
    log,
    null,
  );
}

export const handler = appUnpairHandler(accountsFromEnvironment);
