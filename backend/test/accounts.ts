import type { AccountItem, AccountRecord, Accounts, SubscriptionItem, TrialItem } from "../src/lib/accounts.ts";
import { PLAN_DEFAULTS } from "../src/lib/plans.ts";

/** The accounts table in memory, keeping its items as tableAccounts writes them, for the handlers' tests. */
export function memoryAccounts() {
  const items = new Map<string, Record<string, unknown>>();
  const key = (pk: string, sk: string) => `${pk}|${sk}`;
  const partition = (pk: string) => [...items.entries()].filter(([k]) => k.startsWith(`${pk}|`)).map(([k, item]) => ({ SK: k.slice(pk.length + 1), ...item }));
  const accounts: Accounts = {
    async account(userId) {
      return (items.get(key(`USER#${userId}`, "ACCOUNT")) as AccountItem | undefined) ?? null;
    },
    async record(userId) {
      const record: AccountRecord = { account: null, trial: null, subscription: null, entitlements: null };
      for (const { SK, ...item } of partition(`USER#${userId}`)) {
        if (SK === "ACCOUNT") record.account = item as AccountItem;
        else if (SK === "TRIAL") record.trial = item as unknown as TrialItem;
        else if (SK === "SUBSCRIPTION") record.subscription = item as unknown as SubscriptionItem;
        else if (SK === "ENTITLEMENTS") record.entitlements = item;
      }
      return record;
    },
    async plan(plan) {
      const found = items.get(key(`PLAN#${plan}`, "ENTITLEMENTS"));
      if (found) return found;
      const seeded = { ...PLAN_DEFAULTS[plan] };
      items.set(key(`PLAN#${plan}`, "ENTITLEMENTS"), seeded);
      return seeded;
    },
    async startTrial(userId, { plan, startedAt, endsAt, installationId, computer }) {
      if (items.has(key(`USER#${userId}`, "TRIAL"))) return "exists";
      if (items.has(key(`TRIALCOMPUTER#${computer}`, "CLAIM"))) return "computer_used";
      items.set(key(`USER#${userId}`, "TRIAL"), { plan, startedAt, endsAt, computer, ...(installationId ? { installationId } : {}) });
      items.set(key(`TRIALCOMPUTER#${computer}`, "CLAIM"), { userId, claimedAt: startedAt });
      return "started";
    },
    async acceptTerms(userId, { version, at, installationId, network }) {
      const account = items.get(key(`USER#${userId}`, "ACCOUNT"));
      if (account?.termsVersion === version) return account.termsAcceptedAt as string;
      items.set(key(`USER#${userId}`, `TERMS#${version}`), { acceptedAt: at, ...(installationId ? { installationId } : {}), ...(network ? { network } : {}) });
      items.set(key(`USER#${userId}`, "ACCOUNT"), { createdAt: account?.createdAt ?? at, ...account, termsVersion: version, termsAcceptedAt: at, version: Number(account?.version ?? 0) + 1 });
      return at;
    },
  };
  return {
    accounts,
    item: (pk: string, sk: string) => items.get(key(pk, sk)),
    /** Writes an item as an administrator or the payment webhook would, merged over what is there. */
    put: (pk: string, sk: string, item: Record<string, unknown>) => void items.set(key(pk, sk), { ...items.get(key(pk, sk)), ...item }),
    remove: (pk: string, sk: string) => void items.delete(key(pk, sk)),
    keys: () => [...items.keys()],
  };
}
