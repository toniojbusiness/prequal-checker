import type { APIGatewayProxyEventV2WithJWTAuthorizer } from "aws-lambda";
import { type Accounts, accountsFromEnvironment } from "../lib/accounts.ts";
import { json, jsonBody, route, timestamp } from "../lib/http.ts";
import { LIMITS } from "../lib/phones.ts";
import { checkedPhone, overLimit, phoneDeps, phoneDetails, type PhoneRouteOptions } from "../lib/phoneRoutes.ts";

const PAIR_ID = /^[A-Za-z0-9_-]{22}$/;
const PUBLIC_KEY = /^[A-Za-z0-9_-]{87}$/;
const PROOF = /^[A-Za-z0-9_-]{43}$/;

/**
 * POST /phone/app/pairing {pairId, key, proof, label, platform} (docs/api-contract.md), as GET
 * /phone/app/pairing is checked: the phone's half of the pairing, once its code held: its public key,
 * its proof of the code over both keys, and what kind of phone it is. Kept on the offer, once, with
 * the Cognito device of the phone's sign-in, for the computer to check and finish (POST
 * /phone/pairs). 404 no_pairing where the offer isn't `pairId` any more or expired, 409
 * pairing_answered where a phone answered it first.
 */
export function appPairingAnswerHandler(accounts: () => Accounts, options: PhoneRouteOptions = {}) {
  const { now, phones, log } = phoneDeps(options);
  return route<APIGatewayProxyEventV2WithJWTAuthorizer>(
    checkedPhone(
      accounts,
      phones,
      async ({ event, caller, phone, now: at }) => {
        const body = jsonBody(event);
        const { pairId, key, proof } = body ?? {};
        const details = phoneDetails(body);
        if (typeof pairId !== "string" || !PAIR_ID.test(pairId) || typeof key !== "string" || !PUBLIC_KEY.test(key) || typeof proof !== "string" || !PROOF.test(proof) || !details) {
          return json(400, { error: "bad_request", message: 'The body is {"pairId", "key", "proof", "label": "<the kind of phone>", "platform": "ios" | "android" | "other"}' });
        }
        const table = phones();
        const refused = await overLimit(table, caller.userId, "phonePairing", LIMITS.phonePairing, at);
        if (refused) return refused;
        if (phone.pairing?.pairId !== pairId) return json(404, { error: "no_pairing", message: "That pairing isn't waiting any more: start a new one on your computer" });
        const answered = await table.answer(caller.userId, pairId, { key, proof, ...details, deviceKey: caller.deviceKey, answeredAt: timestamp(at) }, at);
        if (answered === "conflict") return json(409, { error: "pairing_answered", message: "Another phone answered this pairing, or it expired: start a new one on your computer" });
        log.info("phone pairing answered");
        return json(202, { answered: true });
      },
      now,
    ),
    log,
    null,
  );
}

export const handler = appPairingAnswerHandler(accountsFromEnvironment);
