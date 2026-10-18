import type { APIGatewayProxyEventV2WithJWTAuthorizer } from "aws-lambda";
import { checkedAccount } from "../lib/accountCheck.ts";
import { type Accounts, accountsFromEnvironment } from "../lib/accounts.ts";
import { backupsFromEnvironment, MAX_BACKUP_BYTES, versionView } from "../lib/backups.ts";
import { json, route } from "../lib/http.ts";
import type { BackupOptions } from "./backupGet.ts";

/**
 * GET /backup/versions (docs/api-contract.md), as GET /backup is checked: the versions of the
 * account's backup kept, newest first, the newest its backup now. An earlier one is what a bad
 * upload is rolled back to: the app downloads it (GET /backup/versions/{versionId}) and restores
 * its profiles, which its next upload makes the newest again.
 */
export function versionsHandler(accounts: () => Accounts, options: BackupOptions = {}) {
  const now = options.now ?? (() => new Date());
  const backups = options.backups ?? backupsFromEnvironment;
  return route<APIGatewayProxyEventV2WithJWTAuthorizer>(
    checkedAccount(
      accounts,
      async ({ caller }) => json(200, { versions: (await backups().versions(caller.userId)).map(versionView), maxBytes: MAX_BACKUP_BYTES }),
      { session: false, now },
    ),
  );
}

export const handler = versionsHandler(accountsFromEnvironment);
