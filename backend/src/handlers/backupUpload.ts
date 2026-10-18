import type { APIGatewayProxyEventV2WithJWTAuthorizer } from "aws-lambda";
import { checkedAccount } from "../lib/accountCheck.ts";
import { type Accounts, accountsFromEnvironment } from "../lib/accounts.ts";
import { backupsFromEnvironment, LINK_SECONDS, MAX_BACKUP_BYTES, uploadOf } from "../lib/backups.ts";
import { json, jsonBody, route, timestamp } from "../lib/http.ts";
import type { BackupOptions } from "./backupGet.ts";

/**
 * POST /backup/upload {size, sha256, ifMatch} (docs/api-contract.md), as GET /backup is checked: a
 * link the app uploads the account's backup to, for a few minutes, with the headers it must send.
 * The link holds the upload to `size` bytes (413 backup_too_large past MAX_BACKUP_BYTES), to the
 * bytes whose SHA-256 is `sha256`, and to replacing the version whose ETag is `ifMatch`, or to a
 * first backup where it is null: S3 refuses the upload (412) where another computer's came first,
 * and the app merges that one and asks again. What is uploaded is sealed on the computer: the
 * backend never sees it.
 */
export function uploadHandler(accounts: () => Accounts, options: BackupOptions = {}) {
  const now = options.now ?? (() => new Date());
  const backups = options.backups ?? backupsFromEnvironment;
  return route<APIGatewayProxyEventV2WithJWTAuthorizer>(
    checkedAccount(
      accounts,
      async ({ event, caller }) => {
        const asked = uploadOf(jsonBody(event));
        if (!asked) return json(400, { error: "bad_request", message: 'The body is {"size": <bytes>, "sha256": "<the bytes\' SHA-256, base64>", "ifMatch": "<the ETag of the version it replaces>" or null}' });
        if (asked.size > MAX_BACKUP_BYTES) return json(413, { error: "backup_too_large", maxBytes: MAX_BACKUP_BYTES, message: `A backup can be ${MAX_BACKUP_BYTES / 1024 / 1024} MB at most` });
        const link = await backups().uploadUrl(caller.userId, asked);
        return json(200, { upload: { ...link, method: "PUT", expiresAt: timestamp(new Date(now().getTime() + LINK_SECONDS * 1000)) } });
      },
      { session: false, now },
    ),
  );
}

export const handler = uploadHandler(accountsFromEnvironment);
