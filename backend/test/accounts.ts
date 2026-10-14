import { type AccountItem, type Accounts, type AuditEntry, type CodeItem, emptyRecord, type LeaseItem, sortInto, type TesterGrant, type TesterItem } from "../src/lib/accounts.ts";
import { PLAN_DEFAULTS } from "../src/lib/plans.ts";

/**
 * The accounts table in memory, keeping its items as tableAccounts writes them, for the handlers'
 * tests: each write checks the conditions tableAccounts gives DynamoDB, and answers "conflict" where
 * one fails, writing nothing.
 */
export function memoryAccounts() {
  const items = new Map<string, Record<string, unknown>>();
  const key = (pk: string, sk: string) => `${pk}|${sk}`;
  const partition = (pk: string) => [...items.entries()].filter(([k]) => k.startsWith(`${pk}|`)).map(([k, item]) => ({ SK: k.slice(pk.length + 1), ...item }));
  const user = (userId: string) => `USER#${userId}`;
  const account = (userId: string) => items.get(key(user(userId), "ACCOUNT")) as (AccountItem & Record<string, unknown>) | undefined;
  const device = (userId: string, id: string) => items.get(key(user(userId), `DEVICE#${id}`));
  const code = (userId: string, id: string, kind: "device" | "takeover" = "device") => items.get(key(user(userId), `${kind === "takeover" ? "TAKEOVER" : "VERIFY"}#${id}`)) as CodeItem | undefined;
  const lease = (userId: string) => items.get(key(user(userId), "LEASE")) as LeaseItem | undefined;
  const pinned = (userId: string, version: number) => Number(account(userId)?.version ?? 0) === version && !!account(userId);
  const put = (pk: string, sk: string, item: Record<string, unknown>) => void items.set(key(pk, sk), { ...items.get(key(pk, sk)), ...item });
  /** Hooks a test sets to make a write lose a race: run before the write's conditions are checked. */
  const before: { write?: (name: string) => void } = {};
  const writing = (name: string) => before.write?.(name);
  /** The AUDIT items, in the order written. */
  const audits: AuditEntry[] = [];

  const accounts: Accounts = {
    async account(userId) {
      return account(userId) ?? null;
    },
    async record(userId) {
      const record = emptyRecord();
      for (const { SK, ...item } of partition(user(userId))) sortInto(record, SK, item);
      return structuredClone(record);
    },
    async plan(plan) {
      const found = items.get(key(`PLAN#${plan}`, "ENTITLEMENTS"));
      if (found) return found;
      const seeded = { ...PLAN_DEFAULTS[plan] };
      items.set(key(`PLAN#${plan}`, "ENTITLEMENTS"), seeded);
      return seeded;
    },
    async startTrial(userId, { plan, startedAt, endsAt, installationId, computer }) {
      if (items.has(key(user(userId), "TRIAL"))) return "exists";
      if (items.has(key(`TRIALCOMPUTER#${computer}`, "CLAIM"))) return "computer_used";
      items.set(key(user(userId), "TRIAL"), { plan, startedAt, endsAt, computer, ...(installationId ? { installationId } : {}) });
      items.set(key(`TRIALCOMPUTER#${computer}`, "CLAIM"), { userId, claimedAt: startedAt });
      return "started";
    },
    async acceptTerms(userId, { version, at, installationId, network }) {
      const found = account(userId);
      if (found?.termsVersion === version) return found.termsAcceptedAt as string;
      items.set(key(user(userId), `TERMS#${version}`), { acceptedAt: at, ...(installationId ? { installationId } : {}), ...(network ? { network } : {}) });
      items.set(key(user(userId), "ACCOUNT"), { createdAt: found?.createdAt ?? at, ...found, termsVersion: version, termsAcceptedAt: at, version: Number(found?.version ?? 0) + 1 });
      return at;
    },
    async registerDevice(userId, { version, device: { installationId, ...attributes }, was, maxDevices, code: next, recentCodes }) {
      writing("registerDevice");
      const existing = device(userId, installationId);
      if (was === null ? existing : existing?.status !== "REMOVED") return "conflict";
      const found = account(userId);
      if (!pinned(userId, version) || (maxDevices !== null && Number(found?.activeDevices ?? 0) >= maxDevices)) return "conflict";
      items.set(key(user(userId), `DEVICE#${installationId}`), { GSI1PK: `INSTALLATION#${installationId}`, GSI1SK: user(userId), installationId, ...attributes });
      items.set(key(user(userId), `VERIFY#${installationId}`), { ...next });
      put(user(userId), "ACCOUNT", { activeDevices: Number(found?.activeDevices ?? 0) + 1, recentCodes, version: version + 1 });
      return "written";
    },
    async sendCode(userId, { version, status, code: next, recentCodes }) {
      writing("sendCode");
      if (device(userId, next.installationId)?.status !== status || !pinned(userId, version)) return "conflict";
      items.set(key(user(userId), `VERIFY#${next.installationId}`), { ...next });
      put(user(userId), "ACCOUNT", { recentCodes, version: version + 1 });
      return "written";
    },
    async withdrawCode(userId, { version, installationId, codeHash, recentCodes, kind = "device" }) {
      writing("withdrawCode");
      if (code(userId, installationId, kind)?.codeHash !== codeHash || !pinned(userId, version)) return "conflict";
      items.delete(key(user(userId), `${kind === "takeover" ? "TAKEOVER" : "VERIFY"}#${installationId}`));
      put(user(userId), "ACCOUNT", { recentCodes, version: version + 1 });
      return "written";
    },
    async countAttempt(userId, installationId, attempts, kind = "device") {
      writing("countAttempt");
      const found = code(userId, installationId, kind);
      if (!found || found.attempts !== attempts) return "conflict";
      put(user(userId), `${kind === "takeover" ? "TAKEOVER" : "VERIFY"}#${installationId}`, { attempts: attempts + 1 });
      return "written";
    },
    async verifyDevice(userId, { installationId, from, cognitoDeviceKey, codeHash, attempts, at, details }) {
      writing("verifyDevice");
      const found = device(userId, installationId);
      const kept = code(userId, installationId);
      const deviceAsRead = from.status === "PENDING" ? found?.status === "PENDING" : found?.status === "ACTIVE" && (found.cognitoDeviceKey ?? null) === from.cognitoDeviceKey;
      if (!deviceAsRead || kept?.codeHash !== codeHash || kept.attempts !== attempts) return "conflict";
      put(user(userId), `DEVICE#${installationId}`, { status: "ACTIVE", cognitoDeviceKey, verifiedAt: at, lastSeenAt: at, ...details });
      items.delete(key(user(userId), `VERIFY#${installationId}`));
      return "written";
    },
    async touchDevice(userId, installationId, { cognitoDeviceKey, at, details }) {
      writing("touchDevice");
      const found = device(userId, installationId);
      if (found?.status !== "ACTIVE" || found.cognitoDeviceKey !== cognitoDeviceKey) return "conflict";
      put(user(userId), `DEVICE#${installationId}`, { lastSeenAt: at, ...details });
      return "written";
    },
    async removeDevice(userId, { version, installationId, from, at, recentSwaps }) {
      writing("removeDevice");
      const found = account(userId);
      if (device(userId, installationId)?.status !== from || !pinned(userId, version) || Number(found?.activeDevices ?? 0) < 1) return "conflict";
      put(user(userId), `DEVICE#${installationId}`, { status: "REMOVED", removedAt: at });
      put(user(userId), "ACCOUNT", { activeDevices: Number(found?.activeDevices) - 1, recentSwaps, version: version + 1 });
      items.delete(key(user(userId), `VERIFY#${installationId}`));
      return "written";
    },
    async claimProfile(userId, { key: claimed, at, installationId, maxProfiles }) {
      writing("claimProfile");
      if (items.has(key(user(userId), `PROFILE#${claimed}`))) return "exists";
      const found = account(userId);
      if (!found || (maxProfiles !== null && Number(found.activeProfiles ?? 0) >= maxProfiles)) return "limit";
      items.set(key(user(userId), `PROFILE#${claimed}`), { claimedAt: at, ...(installationId ? { installationId } : {}) });
      put(user(userId), "ACCOUNT", { activeProfiles: Number(found.activeProfiles ?? 0) + 1 });
      return "claimed";
    },
    async profileSalt(userId, salt) {
      const found = account(userId);
      if (!found) return null;
      if (!found.profileSalt) put(user(userId), "ACCOUNT", { profileSalt: salt });
      return account(userId)?.profileSalt ?? salt;
    },
    async grantTester(userId, grant, audit) {
      writing("grantTester");
      items.set(key(user(userId), "TESTER"), { GSI1PK: "TESTERS", GSI1SK: user(userId), ...grant });
      audits.push({ ...audit });
    },
    async cancelTester(userId, { at, by }, audit) {
      writing("cancelTester");
      const found = items.get(key(user(userId), "TESTER"));
      if (!found || found.cancelledAt) return "conflict";
      put(user(userId), "TESTER", { cancelledAt: at, cancelledBy: by });
      audits.push({ ...audit });
      return "written";
    },
    async testers() {
      const found: TesterGrant[] = [];
      for (const [k, item] of items) {
        const [pk, sk] = k.split("|");
        if (sk === "TESTER" && item.GSI1PK === "TESTERS") {
          const { GSI1PK, GSI1SK, ...grant } = item;
          found.push({ ...(structuredClone(grant) as unknown as TesterItem), userId: String(pk).slice("USER#".length) });
        }
      }
      return found;
    },
    async putLease(userId, next, now) {
      writing("putLease");
      const found = lease(userId);
      if (found && found.installationId !== next.installationId && found.leaseUntil > now) return "conflict";
      items.set(key(user(userId), "LEASE"), { ...next });
      return "written";
    },
    async sendTakeoverCode(userId, { version, code: next, recentCodes }) {
      writing("sendTakeoverCode");
      if (!pinned(userId, version)) return "conflict";
      items.set(key(user(userId), `TAKEOVER#${next.installationId}`), { ...next });
      put(user(userId), "ACCOUNT", { recentCodes, version: version + 1 });
      return "written";
    },
    async takeOver(userId, { lease: next, fromSessionId, now, codeHash, attempts }) {
      writing("takeOver");
      const found = lease(userId);
      const kept = code(userId, next.installationId, "takeover");
      if (found && found.leaseUntil > now && found.sessionId !== fromSessionId) return "conflict";
      if (kept?.codeHash !== codeHash || kept.attempts !== attempts) return "conflict";
      items.set(key(user(userId), "LEASE"), { ...next });
      items.delete(key(user(userId), `TAKEOVER#${next.installationId}`));
      return "written";
    },
    async releaseLease(userId, installationId) {
      writing("releaseLease");
      if (lease(userId)?.installationId !== installationId) return "conflict";
      items.delete(key(user(userId), "LEASE"));
      return "written";
    },
  };
  return {
    accounts,
    item: (pk: string, sk: string) => items.get(key(pk, sk)),
    /** Writes an item as an administrator or the payment webhook would, merged over what is there. */
    put,
    remove: (pk: string, sk: string) => void items.delete(key(pk, sk)),
    keys: () => [...items.keys()],
    before,
    audits,
  };
}
