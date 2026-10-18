import type { APIGatewayProxyEventV2WithJWTAuthorizer } from "aws-lambda";
import { type Accounts, accountsFromEnvironment } from "../lib/accounts.ts";
import { backupsFromEnvironment, deleteBackup } from "../lib/backups.ts";
import { signedIn, signedOutRefusal } from "../lib/caller.ts";
import { removed, standingOf } from "../lib/devices.ts";
import { json, route } from "../lib/http.ts";
import { log as defaultLog, type Log } from "../lib/log.ts";
import type { BackupOptions } from "./backupGet.ts";

/**
 * DELETE /backup (docs/api-contract.md): deletes the account's backup, every version of it, for
 * good. Any signed-in account may, whatever its plan or state and from any of its computers: it is
 * the account's own data. Only a sign-in the account's password reset ended (401 signed_out), or
 * whose computer was removed (403 device_removed), is refused, as it is everywhere. Answers how many
 * versions there were (0 for none).
 */
export function deleteHandler(accounts: () => Accounts, options: BackupOptions & { log?: Log } = {}) {
  const backups = options.backups ?? backupsFromEnvironment;
  const log = options.log ?? defaultLog;
  return route<APIGatewayProxyEventV2WithJWTAuthorizer>(
    signedIn(async ({ caller }) => {
      const record = await accounts().record(caller.userId);
      const signedOut = signedOutRefusal(record.account, caller);
      if (signedOut) return signedOut;
      if (standingOf(record, caller) === "REMOVED") return removed();
      const versions = await deleteBackup(caller.userId, backups());
      log.info("backup deleted", { versions });
      return json(200, { deleted: versions });
    }),
  );
}

export const handler = deleteHandler(accountsFromEnvironment);
