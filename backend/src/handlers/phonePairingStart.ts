import type { APIGatewayProxyEventV2WithJWTAuthorizer } from "aws-lambda";
import { checkedAccount } from "../lib/accountCheck.ts";
import { type Accounts, accountsFromEnvironment } from "../lib/accounts.ts";
import { deviceOf } from "../lib/devices.ts";
import { json, jsonBody, route, timestamp } from "../lib/http.ts";
import { expiry, LIMITS, PAIRING_SECONDS, PHONES_PER_COMPUTER } from "../lib/phones.ts";
import { overLimit, phoneDeps, type PhoneRouteOptions } from "../lib/phoneRoutes.ts";

/** A pair id, public key and proof as the app makes them (src/shared/phoneCrypto.ts). */
const PAIR_ID = /^[A-Za-z0-9_-]{22}$/;
const PUBLIC_KEY = /^[A-Za-z0-9_-]{87}$/;
const PROOF = /^[A-Za-z0-9_-]{43}$/;

/**
 * POST /phone/pairing {pairId, key, proof} (docs/api-contract.md), behind the account checks, from
 * one of the account's active computers, the session not needed: the computer's half of pairing a
 * phone, which it shows a code for. Its public key and its proof of the code are kept as the
 * account's one offer for PAIRING_SECONDS, in place of any other (another computer's too): the phone
 * signed in to the account reads it (GET /phone/app/pairing) and answers it. 409 phones_full where
 * the computer has its PHONES_PER_COMPUTER paired already, 429 past LIMITS.pairing an hour.
 */
export function pairingStartHandler(accounts: () => Accounts, options: PhoneRouteOptions = {}) {
  const { now, phones, log } = phoneDeps(options);
  return route<APIGatewayProxyEventV2WithJWTAuthorizer>(
    checkedAccount(
      accounts,
      async ({ event, caller, record }) => {
        const { pairId, key, proof } = jsonBody(event) ?? {};
        if (typeof pairId !== "string" || !PAIR_ID.test(pairId) || typeof key !== "string" || !PUBLIC_KEY.test(key) || typeof proof !== "string" || !PROOF.test(proof)) {
          return json(400, { error: "bad_request", message: 'The body is {"pairId": "<22 characters>", "key": "<the P-256 public key, base64url>", "proof": "<its proof of the code, base64url>"}' });
        }
        const at = now();
        const installationId = caller.installationId as string;
        const table = phones();
        const mine = (await table.record(caller.userId, at)).pairs.filter((pair) => pair.installationId === installationId);
        if (mine.length >= PHONES_PER_COMPUTER) return json(409, { error: "phones_full", max: PHONES_PER_COMPUTER, message: `This computer has ${PHONES_PER_COMPUTER} phones paired: unpair one first` });
        const refused = await overLimit(table, caller.userId, "pairing", LIMITS.pairing, at);
        if (refused) return refused;
        const device = deviceOf(record, installationId);
        const computer = { ...(device?.label ? { label: device.label } : {}), ...(device?.platform ? { platform: device.platform } : {}) };
        const expiresAt = expiry(at, PAIRING_SECONDS);
        await table.offer(caller.userId, { pairId, installationId, computer, computerKey: key, computerProof: proof, createdAt: timestamp(at), expiresAt });
        log.info("phone pairing offered");
        return json(201, { pairing: { pairId, expiresAt: timestamp(new Date(expiresAt * 1000)) } });
      },
      { session: false, now },
    ),
    log,
  );
}

export const handler = pairingStartHandler(accountsFromEnvironment);
