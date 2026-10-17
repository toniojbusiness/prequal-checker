import type { APIGatewayProxyEventV2WithJWTAuthorizer } from "aws-lambda";
import { type AccountData, accountDataFromEnvironment } from "../lib/accountData.ts";
import { type Accounts, accountsFromEnvironment } from "../lib/accounts.ts";
import { type Backups, backupsFromEnvironment } from "../lib/backups.ts";
import { signedIn, signedOutRefusal } from "../lib/caller.ts";
import { dataExport } from "../lib/dataExport.ts";
import { removed, standingOf } from "../lib/devices.ts";
import { json, route } from "../lib/http.ts";
import { log as defaultLog, type Log } from "../lib/log.ts";
import { computersOf } from "../lib/referrals.ts";
import { type UserRecords, userRecordsFromEnvironment } from "../lib/users.ts";

export interface AccountDataOptions {
  /** The server's clock. */
  now?: () => Date;
  /** The table's items about the account (accountData.ts). */
  data?: () => AccountData;
  /** The user pool's record of the account's sign-in. */
  users?: () => UserRecords;
  /** The accounts' backups (backups.ts). */
  backups?: () => Backups;
  log?: Log;
}

/**
 * GET /account/data (docs/api-contract.md): everything OneProfile's servers hold about the signed-in
 * account, as a file its owner can read (dataExport.ts): the user pool's sign-in and its remembered
 * devices, every item the table holds about it, wherever it is (accountData.ts, held), and the
 * wholes of the problems it reported, from the reports bucket (accountData.ts, reports), and the
 * versions of its backup kept, from the backup bucket (backups.ts: their sizes and times). Any
 * signed-in account may ask, whatever its state or plan, before the terms are accepted too, as the
 * right to it is the account's: but not with a sign-in a password reset ended or of a computer
 * removed from the account, nor of an account deleted.
 */
export function accountDataHandler(accounts: () => Accounts, options: AccountDataOptions = {}) {
  const now = options.now ?? (() => new Date());
  const data = options.data ?? accountDataFromEnvironment;
  const users = options.users ?? (() => userRecordsFromEnvironment());
  const backups = options.backups ?? backupsFromEnvironment;
  const log = options.log ?? defaultLog;
  return route<APIGatewayProxyEventV2WithJWTAuthorizer>(
    signedIn(async ({ caller }) => {
      const record = await accounts().record(caller.userId);
      const refused = signedOutRefusal(record.account, caller);
      if (refused) return refused;
      if (standingOf(record, caller) === "REMOVED") return removed();
      const pointers = { ...(record.account?.referralCode ? { referralCode: record.account.referralCode } : {}), computers: [...computersOf(record)], installations: record.devices.map((device) => device.installationId) };
      const [items, profile, devices] = await Promise.all([data().held(caller.userId, pointers), users().profile(caller.username), users().devices(caller.username)]);
      const [reports, backup] = await Promise.all([data().reports(items), backups().versions(caller.userId)]);
      log.info("account data downloaded", { items: items.length, devices: devices.length, reports: reports.length, backupVersions: backup.length });
      return json(200, dataExport(now(), caller.userId, profile, devices, items, reports, backup));
    }),
    log,
  );
}

export const handler = accountDataHandler(accountsFromEnvironment);
