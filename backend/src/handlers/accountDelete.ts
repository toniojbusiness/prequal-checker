import type { APIGatewayProxyEventV2WithJWTAuthorizer } from "aws-lambda";
import { type AccountData, accountDataFromEnvironment, type HeldItem, RECENT_SIGN_IN_MINUTES, signedInRecently } from "../lib/accountData.ts";
import { type AccountRecord, type Accounts, accountsFromEnvironment } from "../lib/accounts.ts";
import { type Backups, backupsFromEnvironment, deleteBackup } from "../lib/backups.ts";
import { signedIn, signedOutRefusal } from "../lib/caller.ts";
import { removed, standingOf } from "../lib/devices.ts";
import { json, route, timestamp } from "../lib/http.ts";
import { log as defaultLog, type Log } from "../lib/log.ts";
import type { PaymentProvider } from "../lib/payments.ts";
import { computersOf } from "../lib/referrals.ts";
import { settleRun } from "../lib/runPayments.ts";
import { AT_STAKE, type RunItem, type Runs, runsFromEnvironment } from "../lib/runs.ts";
import { type Relay, relayFromEnvironment } from "../lib/relay.ts";
import { stripeFromEnvironment } from "../lib/stripe.ts";
import { type UserRecords, userRecordsFromEnvironment } from "../lib/users.ts";

export interface AccountDeleteOptions {
  /** The server's clock. */
  now?: () => Date;
  data?: () => AccountData;
  users?: () => Pick<UserRecords, "deleteUser">;
  provider?: () => PaymentProvider;
  runs?: () => Runs;
  /** The accounts' backups (backups.ts). */
  backups?: () => Backups;
  /** The phone relay (relay.ts), whose connections of the account are told and closed. */
  relay?: () => Relay;
  log?: Log;
}

/**
 * DELETE /account (docs/api-contract.md): the signed-in account deleted by its owner, with a
 * sign-in that proved the password within RECENT_SIGN_IN_MINUTES (its token's auth_time: the app
 * signs in again for it), whatever the account's state or plan. The owner's account can't be.
 *
 * In this order, so a deletion that stops part way (Stripe not answering, say) finishes when asked
 * again: each of its OneProfile Run runs whose money is at stake settled (refunded where charged,
 * as it never began: runPayments.ts, settleRun); then in Stripe, each subscription of its customer
 * still on cancelled now (nothing prorated or refunded, as the terms say), the customer deleted
 * (its cards and email go; its payments and invoices stay, as Stripe keeps them), and a Business
 * account's own price archived; then the ACCOUNT item made the mark of the account deleted, which
 * refuses its access tokens still valid to the authorizer (accountData.ts); then every other item
 * the table holds about it deleted (and each problem it reported, its whole in the reports bucket
 * first), its computers' trial claims kept with the account taken off; then its backup, every
 * version of it (backups.ts, deleteBackup); then each of its computers' and phones' connections to
 * the phone relay told the account is gone, and closed (their items went with the rest), so a phone
 * app open on it says so at once; and last the user in the user pool, which ends every sign-in of
 * it. Asked again once deleted,
 * with a token of before (the mark refuses every other route), what is left is seen to again.
 */
export function accountDeleteHandler(accounts: () => Accounts, options: AccountDeleteOptions = {}) {
  const now = options.now ?? (() => new Date());
  const data = options.data ?? accountDataFromEnvironment;
  const users = options.users ?? (() => userRecordsFromEnvironment());
  const provider = options.provider ?? (() => stripeFromEnvironment());
  const runs = options.runs ?? (() => runsFromEnvironment());
  const backups = options.backups ?? backupsFromEnvironment;
  const relay = options.relay ?? relayFromEnvironment;
  const log = options.log ?? defaultLog;
  return route<APIGatewayProxyEventV2WithJWTAuthorizer>(
    signedIn(async ({ caller }) => {
      if (caller.owner) return json(403, { error: "owner_cannot_delete", message: "The owner's account can't be deleted from the app" });
      if (!signedInRecently(caller, now())) return json(403, { error: "recent_sign_in_required", maxAgeMinutes: RECENT_SIGN_IN_MINUTES, message: "Sign in again with the account's password to delete it" });
      const record = await accounts().record(caller.userId);
      const marked = record.account?.deletedAt ? record.account : null;
      if (!marked) {
        const refused = signedOutRefusal(record.account, caller);
        if (refused) return refused;
        if (standingOf(record, caller) === "REMOVED") return removed();
      }
      const pointers = marked
        ? { ...(marked.referralCode ? { referralCode: marked.referralCode } : {}), computers: [...computersOf({ account: marked, trial: null })], installations: [...(marked.installations ?? [])] }
        : { ...(record.account?.referralCode ? { referralCode: record.account.referralCode } : {}), computers: [...computersOf(record)], installations: record.devices.map((device) => device.installationId) };
      if (!marked) {
        const settled = await settleRuns(caller.userId, await data().held(caller.userId, pointers));
        const billing = await endBilling(record);
        await data().markDeleted(caller.userId, timestamp(now()), pointers);
        log.info("account marked deleted", { runsSettled: settled, ...billing });
      }
      const held = await data().held(caller.userId, pointers);
      const erased = await data().erase(caller.userId, held);
      await data().pointersSeenTo(caller.userId);
      const backupVersions = await deleteBackup(caller.userId, backups());
      const relayEnded = await endConnections(held);
      await users().deleteUser(caller.username);
      log.info("account deleted", { items: erased, backupVersions, relayEnded, again: !!marked });
      return json(200, { deleted: true });
    }),
    log,
  );

  /**
   * Tells each of the account's relay connections (of `items`, their items deleted now) that it is
   * gone, and closes it: how many. Never what stops the deletion: a connection the relay can't reach
   * is closed by API Gateway within 2 hours, and refused a ticket to come back.
   */
  async function endConnections(items: readonly HeldItem[]): Promise<number> {
    const connections = items.filter((item) => item.PK.startsWith("PHONE#") && item.SK.startsWith("CONN#") && typeof item.connectionId === "string").map((item) => item.connectionId as string);
    if (!connections.length) return 0;
    let ended = 0;
    try {
      const to = relay();
      await Promise.all(
        connections.map(async (connectionId) => {
          try {
            await to.post(connectionId, { type: "ended", reason: "account_deleted" });
            await to.close(connectionId);
            ended++;
          } catch (err) {
            log.warn("relay connection not ended", { error: err instanceof Error ? err.message : String(err) });
          }
        }),
      );
    } catch (err) {
      log.warn("relay not reached", { error: err instanceof Error ? err.message : String(err) });
    }
    return ended;
  }

  /** Settles each of the account's runs whose money is at stake (of `items`), as none of them will begin now: how many. */
  async function settleRuns(userId: string, items: readonly HeldItem[]): Promise<number> {
    const open = items.filter((item) => item.SK.startsWith("RUN#") && AT_STAKE.has(item.state as RunItem["state"]));
    for (const item of open) {
      const { PK: _pk, SK: _sk, ...run } = item;
      await settleRun({ runs: runs(), provider: provider(), now, log }, { userId, run: run as unknown as RunItem, reason: "never_began" });
    }
    return open.length;
  }

  /** Ends what Stripe bills the account for: its subscriptions still on cancelled now, its customer deleted, a Business account's own price archived. */
  async function endBilling(record: AccountRecord): Promise<{ subscriptionsCancelled: number; customerDeleted: boolean }> {
    const customerId = record.account?.providerCustomerId;
    let cancelled = 0;
    if (customerId) {
      for (const subscription of await provider().liveSubscriptions(customerId)) {
        await provider().endSubscription(subscription.id, "now");
        cancelled++;
      }
      await provider().deleteCustomer(customerId);
    }
    if (record.business?.priceId) await provider().archivePrice(record.business.priceId);
    return { subscriptionsCancelled: cancelled, customerDeleted: !!customerId };
  }
}

export const handler = accountDeleteHandler(accountsFromEnvironment);
