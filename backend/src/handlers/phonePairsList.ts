import type { APIGatewayProxyEventV2WithJWTAuthorizer } from "aws-lambda";
import { checkedAccount } from "../lib/accountCheck.ts";
import { type Accounts, accountsFromEnvironment } from "../lib/accounts.ts";
import { json, route } from "../lib/http.ts";
import { connectionsOf, pairView, PHONES_PER_COMPUTER } from "../lib/phones.ts";
import { phoneDeps, type PhoneRouteOptions } from "../lib/phoneRoutes.ts";

/**
 * GET /phone/pairs (docs/api-contract.md), as POST /phone/pairing is checked: this computer's
 * paired phones, oldest first, each with what kind of phone it is, when it was paired and whether
 * it is connected to the relay now; and how many a computer may have.
 */
export function pairsListHandler(accounts: () => Accounts, options: PhoneRouteOptions = {}) {
  const { now, phones, log } = phoneDeps(options);
  return route<APIGatewayProxyEventV2WithJWTAuthorizer>(
    checkedAccount(
      accounts,
      async ({ caller }) => {
        const record = await phones().record(caller.userId, now());
        const mine = record.pairs.filter((pair) => pair.installationId === caller.installationId);
        return json(200, { pairs: mine.map((pair) => pairView(pair, "computer", connectionsOf(record, pair).phone.length > 0)), max: PHONES_PER_COMPUTER });
      },
      { session: false, now },
    ),
    log,
  );
}

export const handler = pairsListHandler(accountsFromEnvironment);
