import type { APIGatewayProxyEventV2WithJWTAuthorizer } from "aws-lambda";
import { checkedAccount } from "../lib/accountCheck.ts";
import { type Accounts, accountsFromEnvironment } from "../lib/accounts.ts";
import { backupsFromEnvironment, linkedVersion, VERSION_ID } from "../lib/backups.ts";
import { json, route } from "../lib/http.ts";
import type { BackupOptions } from "./backupGet.ts";

/**
 * GET /backup/versions/{versionId} (docs/api-contract.md), as GET /backup is checked: one version
 * of the account's backup, with a link to download it for a few minutes; 404
 * backup_version_not_found for one the account's backup doesn't have (another account's included,
 * as each account's versions are only its own key's).
 */
export function versionHandler(accounts: () => Accounts, options: BackupOptions = {}) {
  const now = options.now ?? (() => new Date());
  const backups = options.backups ?? backupsFromEnvironment;
  return route<APIGatewayProxyEventV2WithJWTAuthorizer>(
    checkedAccount(
      accounts,
      async ({ event, caller }) => {
        const versionId = decodeURIComponent(event.pathParameters?.versionId ?? "");
        const missing = json(404, { error: "backup_version_not_found", message: "The account's backup has no such version" });
        if (!VERSION_ID.test(versionId)) return missing;
        const store = backups();
        const version = await store.version(caller.userId, versionId);
        return version ? json(200, { backup: await linkedVersion(store, caller.userId, version, now()) }) : missing;
      },
      { session: false, now },
    ),
  );
}

export const handler = versionHandler(accountsFromEnvironment);
