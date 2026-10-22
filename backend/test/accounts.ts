import { type AccountItem, type Accounts, type AuditEntry, type BusinessInvite, type BusinessItem, emptyRecord, type LeaseItem, LIMITS_REASON, type LimitsSet, sortInto, type TesterGrant, type TesterItem } from "../src/lib/accounts.ts";
import { OWNER_LIMITS, PLAN_DEFAULTS } from "../src/lib/plans.ts";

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
  const lease = (userId: string) => items.get(key(user(userId), "LEASE")) as LeaseItem | undefined;
  const pinned = (userId: string, version: number) => Number(account(userId)?.version ?? 0) === version && !!account(userId);
  const put = (pk: string, sk: string, item: Record<string, unknown>) => void items.set(key(pk, sk), { ...items.get(key(pk, sk)), ...item });
  /** Hooks a test sets to make a write lose a race: run before the write's conditions are checked. */
  const before: { write?: (name: string) => void } = {};
  const writing = (name: string) => before.write?.(name);
  /** The AUDIT items, in the order written. */
  const audits: AuditEntry[] = [];
  /** The owner's limits written to the account's ENTITLEMENTS item, as tableAccounts' limitsUpdate writes them. */
  const setLimits = (userId: string, { settings, at, by }: LimitsSet) => {
    const item: Record<string, unknown> = { ...items.get(key(user(userId), "ENTITLEMENTS")), grantedBy: by, grantedAt: at, reason: LIMITS_REASON };
    for (const name of OWNER_LIMITS) {
      if (settings[name] === "plan") delete item[name];
      else item[name] = settings[name];
    }
    items.set(key(user(userId), "ENTITLEMENTS"), item);
  };

  const accounts: Accounts = {
    async account(userId) {
      return account(userId) ?? null;
    },
    async record(userId) {
      const record = emptyRecord();
      for (const { SK, ...item } of partition(user(userId))) sortInto(record, SK, item);
      return structuredClone(record);
    },
    async planItem(plan) {
      return items.get(key(`PLAN#${plan}`, "ENTITLEMENTS")) ?? null;
    },
    async plan(plan) {
      const found = items.get(key(`PLAN#${plan}`, "ENTITLEMENTS"));
      if (found) return found;
      const seeded = { ...PLAN_DEFAULTS[plan] };
      items.set(key(`PLAN#${plan}`, "ENTITLEMENTS"), seeded);
      return seeded;
    },
    async startTrial(userId, { plan, startedAt, signups, installationId, computer }) {
      if (items.has(key(user(userId), "TRIAL"))) return "exists";
      if (items.has(key(`TRIALCOMPUTER#${computer}`, "CLAIM"))) return "computer_used";
      items.set(key(user(userId), "TRIAL"), { plan, startedAt, signups, signupsUsed: 0, computer, ...(installationId ? { installationId } : {}) });
      items.set(key(`TRIALCOMPUTER#${computer}`, "CLAIM"), { userId, claimedAt: startedAt });
      return "started";
    },
    async takeTrialSignup(userId, { profile, site, person, at, seen, last }) {
      writing("takeTrialSignup");
      if (items.has(key(`RUNS#${userId}`, `TRIALSIGNUP#${site}#${person}`))) return "exists";
      const trial = items.get(key(user(userId), "TRIAL"));
      if (!trial || (trial.signupsUsed ?? 0) !== seen) return "conflict";
      items.set(key(`RUNS#${userId}`, `TRIALSIGNUP#${site}#${person}`), { profile, person, takenAt: at });
      items.set(key(user(userId), "TRIAL"), { ...trial, signupsUsed: seen + 1, ...(last ? { usedUpAt: at } : {}) });
      return "taken";
    },
    async trialSignupTaken(userId, site, person) {
      return items.has(key(`RUNS#${userId}`, `TRIALSIGNUP#${site}#${person}`));
    },
    async acceptTerms(userId, { version, at, installationId, network }) {
      const found = account(userId);
      if (found?.termsVersion === version) return found.termsAcceptedAt as string;
      items.set(key(user(userId), `TERMS#${version}`), { acceptedAt: at, ...(installationId ? { installationId } : {}), ...(network ? { network } : {}) });
      items.set(key(user(userId), "ACCOUNT"), { createdAt: found?.createdAt ?? at, ...found, termsVersion: version, termsAcceptedAt: at, version: Number(found?.version ?? 0) + 1 });
      return at;
    },
    async registerDevice(userId, { version, device: { installationId, ...attributes }, was, maxDevices, replacing = [] }) {
      writing("registerDevice");
      const existing = device(userId, installationId);
      if (was === null ? existing : existing?.status !== "REMOVED") return "conflict";
      const found = account(userId);
      const active = Number(found?.activeDevices ?? 0);
      if (!pinned(userId, version)) return "conflict";
      if (replacing.length === 0 ? maxDevices !== null && active >= maxDevices : active < replacing.length || replacing.some((replaced) => device(userId, replaced)?.status !== "ACTIVE")) return "conflict";
      items.set(key(user(userId), `DEVICE#${installationId}`), { GSI1PK: `INSTALLATION#${installationId}`, GSI1SK: user(userId), installationId, ...attributes });
      for (const replaced of replacing) put(user(userId), `DEVICE#${replaced}`, { status: "REMOVED", removedAt: attributes.registeredAt, replacedBy: installationId });
      put(user(userId), "ACCOUNT", { activeDevices: replacing.length === 0 ? active + 1 : active - (replacing.length - 1), version: version + 1 });
      return "written";
    },
    async retireDevices(userId, { version, devices, at }) {
      writing("retireDevices");
      const active = Number(account(userId)?.activeDevices ?? 0);
      if (!pinned(userId, version) || active < devices.length || devices.some(({ installationId }) => device(userId, installationId)?.status !== "ACTIVE")) return "conflict";
      for (const { installationId, keptBy } of devices) put(user(userId), `DEVICE#${installationId}`, { status: "REMOVED", removedAt: at, replacedBy: keptBy });
      put(user(userId), "ACCOUNT", { activeDevices: active - devices.length, version: version + 1 });
      return "written";
    },
    async rebindDevice(userId, { installationId, from, cognitoDeviceKey, at, details, computer }) {
      writing("rebindDevice");
      const found = device(userId, installationId);
      const asRead = from.status === "PENDING" ? found?.status === "PENDING" : found?.status === "ACTIVE" && (found.cognitoDeviceKey ?? null) === from.cognitoDeviceKey;
      if (!asRead) return "conflict";
      put(user(userId), `DEVICE#${installationId}`, { status: "ACTIVE", cognitoDeviceKey, verifiedAt: at, lastSeenAt: at, ...details, ...(computer ? { computer } : {}) });
      return "written";
    },
    async touchDevice(userId, installationId, { cognitoDeviceKey, at, details, computer }) {
      writing("touchDevice");
      const found = device(userId, installationId);
      if (found?.status !== "ACTIVE" || found.cognitoDeviceKey !== cognitoDeviceKey) return "conflict";
      put(user(userId), `DEVICE#${installationId}`, { lastSeenAt: at, ...details, ...(computer ? { computer } : {}) });
      return "written";
    },
    async removeDevice(userId, { version, installationId, from, at, recentSwaps }) {
      writing("removeDevice");
      const found = account(userId);
      if (device(userId, installationId)?.status !== from || !pinned(userId, version) || Number(found?.activeDevices ?? 0) < 1) return "conflict";
      put(user(userId), `DEVICE#${installationId}`, { status: "REMOVED", removedAt: at });
      put(user(userId), "ACCOUNT", { activeDevices: Number(found?.activeDevices) - 1, recentSwaps, version: version + 1 });
      return "written";
    },
    async claimProfile(userId, { key: claimed, ...claim }, maxProfiles) {
      writing("claimProfile");
      if (items.has(key(user(userId), `PROFILE#${claimed}`))) return "exists";
      const found = account(userId);
      if (!found || (maxProfiles !== null && Number(found.activeProfiles ?? 0) >= maxProfiles)) return "limit";
      items.set(key(user(userId), `PROFILE#${claimed}`), structuredClone(claim));
      put(user(userId), "ACCOUNT", { activeProfiles: Number(found.activeProfiles ?? 0) + 1 });
      return "claimed";
    },
    async moveProfile(userId, { from, to: { key: moved, ...claim }, counted }) {
      writing("moveProfile");
      const was = items.get(key(user(userId), `PROFILE#${from.key}`));
      if (!was || (was.partial === true) !== !!from.partial || (was.profile ?? null) !== (from.profile ?? null)) return "conflict";
      if (items.has(key(user(userId), `PROFILE#${moved}`))) return "conflict";
      if (counted && !pinned(userId, counted.version)) return "conflict";
      items.delete(key(user(userId), `PROFILE#${from.key}`));
      items.set(key(user(userId), `PROFILE#${moved}`), structuredClone(claim));
      if (counted) put(user(userId), "ACCOUNT", { [counted.field]: counted.times, version: counted.version + 1 });
      return "written";
    },
    async rebindProfile(userId, claimed, { profile, anchor, anchors, ran }) {
      writing("rebindProfile");
      const was = items.get(key(user(userId), `PROFILE#${claimed}`));
      if (!was) return "conflict";
      put(user(userId), `PROFILE#${claimed}`, { profile, ...(anchor && !was.anchor ? { anchor } : {}), ...(anchors?.length && !was.anchors ? { anchors: [...anchors] } : {}) });
      if (ran) delete items.get(key(user(userId), `PROFILE#${claimed}`))!.draft;
      return "written";
    },
    async ranProfile(userId, claimed) {
      writing("ranProfile");
      const was = items.get(key(user(userId), `PROFILE#${claimed}`));
      if (!was?.draft) return "conflict";
      delete was.draft;
      return "written";
    },
    async releaseProfiles(userId, drafts) {
      writing("releaseProfiles");
      if (!drafts.length) return "written";
      const found = account(userId);
      const still = drafts.every((draft) => {
        const was = items.get(key(user(userId), `PROFILE#${draft.key}`));
        return was?.draft === true && was.profile === draft.profile;
      });
      if (!still || !found || Number(found.activeProfiles ?? 0) < drafts.length) return "conflict";
      for (const draft of drafts) items.delete(key(user(userId), `PROFILE#${draft.key}`));
      put(user(userId), "ACCOUNT", { activeProfiles: Number(found.activeProfiles) - drafts.length });
      return "written";
    },
    async profileSalt(userId, salt) {
      const found = account(userId);
      if (!found) return null;
      if (!found.profileSalt) put(user(userId), "ACCOUNT", { profileSalt: salt });
      return account(userId)?.profileSalt ?? salt;
    },
    async signOutBefore(userId, at) {
      if (!account(userId)) return "conflict";
      put(user(userId), "ACCOUNT", { signedOutAt: at });
      return "written";
    },
    async assignReferralCode(userId, code, at) {
      if (items.get(key(`REFERRALCODE#${code}`, "CODE"))) return "taken";
      const account = items.get(key(user(userId), "ACCOUNT"));
      if (!account) return null;
      if (account.referralCode) return account.referralCode as string;
      put(`REFERRALCODE#${code}`, "CODE", { userId, createdAt: at });
      put(user(userId), "ACCOUNT", { referralCode: code });
      return code;
    },
    async recordComputer(userId, computer) {
      const account = items.get(key(user(userId), "ACCOUNT"));
      if (!account) return;
      const seen = account.computers instanceof Set ? account.computers : new Set<string>();
      put(user(userId), "ACCOUNT", { computers: new Set([...seen, computer]) });
    },
    async grantTester(userId, grant, audit, limits) {
      writing("grantTester");
      items.set(key(user(userId), "TESTER"), { GSI1PK: "TESTERS", GSI1SK: user(userId), ...grant });
      if (limits) setLimits(userId, limits);
      audits.push({ ...audit });
    },
    async setLimits(userId, limits, audit) {
      writing("setLimits");
      setLimits(userId, limits);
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
    async business(userId) {
      const found = items.get(key(user(userId), "BUSINESS"));
      if (!found) return null;
      const { GSI1PK: _pk, GSI1SK: _sk, ...invite } = found;
      return structuredClone(invite) as unknown as BusinessItem;
    },
    async inviteBusiness(userId, invite, audit, limits) {
      writing("inviteBusiness");
      const found = items.get(key(user(userId), "BUSINESS"));
      if (found && !(typeof found.endsAt === "string" && found.endsAt <= invite.invitedAt)) return "conflict";
      items.set(key(user(userId), "BUSINESS"), { GSI1PK: "BUSINESS", GSI1SK: user(userId), ...invite });
      if (limits) setLimits(userId, limits);
      audits.push({ ...audit });
      return "written";
    },
    async priceBusiness(userId, { priceCents, priceId, at, seenPriceId }, audit) {
      writing("priceBusiness");
      const found = items.get(key(user(userId), "BUSINESS"));
      if (!found || found.priceId !== seenPriceId || found.endedAt) return "conflict";
      put(user(userId), "BUSINESS", { priceCents, priceId, priceChangedAt: at });
      audits.push({ ...audit });
      return "written";
    },
    async endBusiness(userId, { at, endsAt, by }, audit) {
      writing("endBusiness");
      const found = items.get(key(user(userId), "BUSINESS"));
      if (!found || (typeof found.endsAt === "string" && found.endsAt <= endsAt)) return "conflict";
      put(user(userId), "BUSINESS", { endedAt: at, endsAt, endedBy: by });
      audits.push({ ...audit });
      return "written";
    },
    async businesses() {
      const found: BusinessInvite[] = [];
      for (const [k, item] of items) {
        const [pk, sk] = k.split("|");
        if (sk === "BUSINESS" && item.GSI1PK === "BUSINESS") {
          const { GSI1PK, GSI1SK, ...invite } = item;
          found.push({ ...(structuredClone(invite) as unknown as BusinessItem), userId: String(pk).slice("USER#".length) });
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
    async takeOver(userId, { lease: next, fromSessionId, now }) {
      writing("takeOver");
      const found = lease(userId);
      if (found && found.leaseUntil > now && found.sessionId !== fromSessionId) return "conflict";
      items.set(key(user(userId), "LEASE"), { ...next });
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
