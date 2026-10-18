import type { APIGatewayProxyEventV2WithJWTAuthorizer } from "aws-lambda";
import { checkedAccount } from "../lib/accountCheck.ts";
import { type Accounts, accountsFromEnvironment } from "../lib/accounts.ts";
import { json, route, timestamp } from "../lib/http.ts";
import { phoneDeps, type PhoneRouteOptions } from "../lib/phoneRoutes.ts";

/**
 * GET /phone/pairing (docs/api-contract.md), as POST /phone/pairing is checked: the computer's
 * offer, which it asks every few seconds while it shows the code, and once the phone answered,
 * the phone's half (its public key and proof of the code, which the computer checks before it
 * finishes the pairing, and what kind of phone it is). 404 no_pairing where the account's offer
 * isn't this computer's, has expired, or there is none.
 */
export function pairingGetHandler(accounts: () => Accounts, options: PhoneRouteOptions = {}) {
  const { now, phones, log } = phoneDeps(options);
  return route<APIGatewayProxyEventV2WithJWTAuthorizer>(
    checkedAccount(
      accounts,
      async ({ caller }) => {
        const { pairing } = await phones().record(caller.userId, now());
        if (!pairing || pairing.installationId !== caller.installationId) return json(404, { error: "no_pairing", message: "This computer has no pairing waiting: start one again" });
        const phone = pairing.phone ? { key: pairing.phone.key, proof: pairing.phone.proof, label: pairing.phone.label, platform: pairing.phone.platform, answeredAt: pairing.phone.answeredAt } : null;
        return json(200, { pairing: { pairId: pairing.pairId, expiresAt: timestamp(new Date(pairing.expiresAt * 1000)), phone } });
      },
      { session: false, now },
    ),
    log,
  );
}

export const handler = pairingGetHandler(accountsFromEnvironment);
