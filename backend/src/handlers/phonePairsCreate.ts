import type { APIGatewayProxyEventV2WithJWTAuthorizer } from "aws-lambda";
import { checkedAccount } from "../lib/accountCheck.ts";
import { type Accounts, accountsFromEnvironment } from "../lib/accounts.ts";
import { json, jsonBody, route, timestamp } from "../lib/http.ts";
import { connectionsOf, type PairItem, pairView, PHONES_PER_COMPUTER } from "../lib/phones.ts";
import { phoneDeps, type PhoneRouteOptions } from "../lib/phoneRoutes.ts";
import { broadcast } from "../lib/relay.ts";

/**
 * POST /phone/pairs {pairId} (docs/api-contract.md), as POST /phone/pairing is checked: the pairing
 * finished, once the computer has checked the phone's proof of the code (GET /phone/pairing). The
 * offer becomes the pair (a PAIR# item: this computer, the phone's kind, and the Cognito device of
 * the phone's sign-in, which alone may use it), in one transaction that deletes the offer and any
 * pair the phone had before, as a phone pairs with one computer at a time; that pair's computer is
 * told it was undone. 404 no_pairing where the offer isn't this computer's answered one any more.
 */
export function pairsCreateHandler(accounts: () => Accounts, options: PhoneRouteOptions = {}) {
  const { now, phones, relay, log } = phoneDeps(options);
  return route<APIGatewayProxyEventV2WithJWTAuthorizer>(
    checkedAccount(
      accounts,
      async ({ event, caller }) => {
        const { pairId } = jsonBody(event) ?? {};
        if (typeof pairId !== "string" || !/^[A-Za-z0-9_-]{22}$/.test(pairId)) return json(400, { error: "bad_request", message: 'The body is {"pairId": "<the pairing\'s id>"}' });
        const at = now();
        const table = phones();
        const record = await table.record(caller.userId, at);
        const { pairing } = record;
        if (!pairing?.phone || pairing.pairId !== pairId || pairing.installationId !== caller.installationId) return json(404, { error: "no_pairing", message: "The phone's answer to this pairing isn't there any more: pair it again" });
        const phone = pairing.phone;
        if (record.pairs.filter((p) => p.installationId === caller.installationId && p.phoneDeviceKey !== phone.deviceKey).length >= PHONES_PER_COMPUTER) {
          return json(409, { error: "phones_full", max: PHONES_PER_COMPUTER, message: `This computer has ${PHONES_PER_COMPUTER} phones paired: unpair one first` });
        }
        const replaced = record.pairs.filter((p) => p.phoneDeviceKey === phone.deviceKey);
        const pair: PairItem = {
          pairId,
          installationId: pairing.installationId,
          computer: pairing.computer,
          phone: { label: phone.label, platform: phone.platform },
          phoneDeviceKey: phone.deviceKey,
          pairedAt: timestamp(at),
        };
        if ((await table.pair(caller.userId, pair, replaced.map((p) => p.pairId))) === "conflict") return json(404, { error: "no_pairing", message: "The phone's answer to this pairing isn't there any more: pair it again" });
        for (const old of replaced) {
          const { computer, phone: theirs } = connectionsOf(record, old);
          await broadcast(relay(), table, caller.userId, [...computer, ...theirs], { type: "unpaired", pairId: old.pairId }, log);
        }
        log.info("phone paired", { replaced: replaced.length });
        return json(201, { pair: pairView(pair, "computer", false) });
      },
      { session: false, now },
    ),
    log,
  );
}

export const handler = pairsCreateHandler(accountsFromEnvironment);
