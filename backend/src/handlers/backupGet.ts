import type { APIGatewayProxyEventV2WithJWTAuthorizer } from "aws-lambda";
import { checkedAccount } from "../lib/accountCheck.ts";
import { type Accounts, accountsFromEnvironment } from "../lib/accounts.ts";
import { type Backups, backupsFromEnvironment, linkedVersion, MAX_BACKUP_BYTES } from "../lib/backups.ts";
import { json, route } from "../lib/http.ts";

/** What the backup routes are given: the clock and the backups' bucket. Tests give their own. */
export interface BackupOptions {
  now?: () => Date;
  backups?: () => Backups;
}

/**
 * GET /backup (docs/api-contract.md), behind the account checks, from one of the account's active
 * devices (the plan's computers), the session not needed: the account's backup now, with a link to
 * download it for a few minutes, or null where it has none; and the biggest one taken. The app asks
 * as it opens and every few minutes while its backup is on, and downloads only a version it hasn't
 * synced (its ETag).
 */
export function getHandler(accounts: () => Accounts, options: BackupOptions = {}) {
  const now = options.now ?? (() => new Date());
  const backups = options.backups ?? backupsFromEnvironment;
  return route<APIGatewayProxyEventV2WithJWTAuthorizer>(
    checkedAccount(
      accounts,
      async ({ caller }) => {
        const store = backups();
        const latest = await store.latest(caller.userId);
        return json(200, { backup: latest ? await linkedVersion(store, caller.userId, latest, now()) : null, maxBytes: MAX_BACKUP_BYTES });
      },
      { session: false, now },
    ),
  );
}

export const handler = getHandler(accountsFromEnvironment);
