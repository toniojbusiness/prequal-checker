import type { APIGatewayProxyEventV2WithJWTAuthorizer } from "aws-lambda";
import { type Accounts, accountsFromEnvironment } from "../lib/accounts.ts";
import { json, route, timestamp } from "../lib/http.ts";
import { LIMITS } from "../lib/phones.ts";
import { checkedPhone, overLimit, phoneDeps, type PhoneRouteOptions } from "../lib/phoneRoutes.ts";

/**
 * GET /phone/app/pairing (docs/api-contract.md), the phone app's, behind its checks (checkedPhone):
 * the account's pairing offer, which the phone checks the code typed on it against before it
 * answers: the pairing's id, the computer's public key and proof of the code, which computer, and
 * until when. 404 no_pairing where there is none (or it expired), 409 pairing_answered where another
 * phone answered it first, 429 past LIMITS.phonePairing an hour.
 */
export function appPairingGetHandler(accounts: () => Accounts, options: PhoneRouteOptions = {}) {
  const { now, phones, log } = phoneDeps(options);
  return route<APIGatewayProxyEventV2WithJWTAuthorizer>(
    checkedPhone(
      accounts,
      phones,
      async ({ caller, phone, now: at }) => {
        const refused = await overLimit(phones(), caller.userId, "phonePairing", LIMITS.phonePairing, at);
        if (refused) return refused;
        const { pairing } = phone;
        if (!pairing) return json(404, { error: "no_pairing", message: "No computer is pairing a phone now: choose Pair a phone in OneProfile on your computer" });
        if (pairing.phone) return json(409, { error: "pairing_answered", message: "Another phone answered this pairing: start a new one on your computer" });
        return json(200, { pairing: { pairId: pairing.pairId, key: pairing.computerKey, proof: pairing.computerProof, computer: pairing.computer, expiresAt: timestamp(new Date(pairing.expiresAt * 1000)) } });
      },
      now,
    ),
    log,
    null,
  );
}

export const handler = appPairingGetHandler(accountsFromEnvironment);
