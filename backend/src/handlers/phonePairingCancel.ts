import type { APIGatewayProxyEventV2WithJWTAuthorizer } from "aws-lambda";
import { checkedAccount } from "../lib/accountCheck.ts";
import { type Accounts, accountsFromEnvironment } from "../lib/accounts.ts";
import { json, route } from "../lib/http.ts";
import { phoneDeps, type PhoneRouteOptions } from "../lib/phoneRoutes.ts";

/**
 * DELETE /phone/pairing (docs/api-contract.md), as POST /phone/pairing is checked: the computer's
 * offer withdrawn (the user closed its code, or the phone's proof didn't hold), where it is still
 * this computer's. Answers the same whether there was one or not.
 */
export function pairingCancelHandler(accounts: () => Accounts, options: PhoneRouteOptions = {}) {
  const { now, phones, log } = phoneDeps(options);
  return route<APIGatewayProxyEventV2WithJWTAuthorizer>(
    checkedAccount(
      accounts,
      async ({ caller }) => {
        const table = phones();
        const { pairing } = await table.record(caller.userId, now());
        if (pairing?.installationId === caller.installationId) {
          await table.cancel(caller.userId, pairing.pairId);
          log.info("phone pairing cancelled", { answered: !!pairing.phone });
        }
        return json(200, { cancelled: true });
      },
      { session: false, now },
    ),
    log,
  );
}

export const handler = pairingCancelHandler(accountsFromEnvironment);
