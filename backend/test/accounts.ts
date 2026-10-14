import type { AccountItem, Accounts } from "../src/lib/accounts.ts";

/** The accounts table in memory, keeping its items as tableAccounts writes them, for the handlers' tests. */
export function memoryAccounts() {
  const items = new Map<string, Record<string, unknown>>();
  const key = (pk: string, sk: string) => `${pk}|${sk}`;
  const accounts: Accounts = {
    async account(userId) {
      return (items.get(key(`USER#${userId}`, "ACCOUNT")) as AccountItem | undefined) ?? null;
    },
    async acceptTerms(userId, { version, at, installationId, network }) {
      const account = items.get(key(`USER#${userId}`, "ACCOUNT"));
      if (account?.termsVersion === version) return account.termsAcceptedAt as string;
      items.set(key(`USER#${userId}`, `TERMS#${version}`), { acceptedAt: at, ...(installationId ? { installationId } : {}), ...(network ? { network } : {}) });
      items.set(key(`USER#${userId}`, "ACCOUNT"), { createdAt: account?.createdAt ?? at, ...account, termsVersion: version, termsAcceptedAt: at, version: Number(account?.version ?? 0) + 1 });
      return at;
    },
  };
  return { accounts, item: (pk: string, sk: string) => items.get(key(pk, sk)) };
}
