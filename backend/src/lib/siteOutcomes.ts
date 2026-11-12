import { ConditionalCheckFailedException, DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { DynamoDBDocumentClient, QueryCommand, UpdateCommand } from "@aws-sdk/lib-dynamodb";

/**
 * How sites go in customers' runs (docs/aws-architecture.md, "Site outcomes, as built"): after each
 * site of a run, a customer's app says how it ended (POST /site-outcomes, a few at a time): the
 * site's id, the catalog's version, the app's version and platform, the outcome's kind and, for one
 * that didn't make an account, a short category and the reason in a line, with profile details,
 * emails, codes, page text and links' details taken out on the computer (src/main/siteOutcomes.ts),
 * and again here (cleanReason). Nothing says which account, profile or run an outcome was: each is
 * added into its site's counts for the day (SITEOUTCOMES), with a few of the latest reasons, and
 * gone after OUTCOME_DAYS. The owner's Site problems panel reads them (GET /admin/runs?view=sites):
 * the sites failing most, and those whose runs now go worse than they usually do. The owner decides
 * what to fix; nothing turns a site off by itself.
 *
 * A test run's outcomes (the app's --test-mode, which submits nothing) are kept apart
 * (SITEOUTCOMES#TEST), so they never count as customers'.
 */

/**
 * How a site's run ended, as the app says it: an account made (or a prequalification or quote
 * done), one there already, a hard-pull application filled for the user to submit (`ready`: the
 * site worked, and the app never submits one), skipped, failed, or under Needs you.
 */
export const OUTCOME_KINDS = ["made", "account-exists", "ready", "skipped", "failed", "needs-you"] as const;
export type OutcomeKind = (typeof OUTCOME_KINDS)[number];

/**
 * Why a run didn't make an account, in a word (the app's src/shared/types.ts SITE_PROBLEMS): a bot
 * check, the connection blocked, an Access Denied page, an anti-spam list, the time limit, the site
 * unreachable, the page not as the site's file expects, an emailed code, a question, something to
 * review, or anything else.
 */
export const PROBLEM_CATEGORIES = ["bot-check", "blocked", "access-denied", "spam-filter", "timeout", "network", "page-changed", "code", "question", "review", "error"] as const;
export type ProblemCategory = (typeof PROBLEM_CATEGORIES)[number];

/** How long a day's counts are kept, and what the panel reads. */
export const OUTCOME_DAYS = 30;
/** The most outcomes a request may carry, and the longest reason. */
export const OUTCOMES_PER_REQUEST = 50;
export const REASON_LENGTH = 200;
/** The most outcomes an account may send in a UTC day: a Business account's many profiles' runs, and no flood past them. */
export const OUTCOMES_PER_DAY = 10_000;
/** How many of a day's reasons a site keeps: one a slot, the same reason always in the same one. */
export const SAMPLE_SLOTS = 5;

/** The days the panel calls recent, and the week it counts failures over: today's included. */
export const RECENT_DAYS = 3;
export const WEEK_DAYS = 7;
/** A site is changed where its recent runs made accounts this much less often than its usual (a share), with at least this many runs in each. */
export const CHANGE_DROP = 0.3;
export const CHANGE_RECENT_RUNS = 3;
export const CHANGE_USUAL_RUNS = 10;
/** The most sites the panel lists. */
export const PROBLEM_SITES = 200;

const DAY_MS = 86_400_000;

/** The partitions every site's daily counts are in: customers' runs, and test runs apart. */
export const SITE_OUTCOMES = "SITEOUTCOMES";
export const TEST_OUTCOMES = "SITEOUTCOMES#TEST";
export const outcomeKey = (test: boolean, day: string, siteId: string) => ({ PK: test ? TEST_OUTCOMES : SITE_OUTCOMES, SK: `DAY#${day}#SITE#${siteId}` });
/** An account's count of the outcomes it sent in a UTC day: gone the day after. */
export const outcomeLimitKey = (userId: string, day: string) => ({ PK: `SITEOUTCOMELIMIT#${userId}`, SK: `DAY#${day}` });

/** A site's id, as its file is named (scripts/sites.mjs): kebab-case. */
const SITE_ID = /^[a-z0-9]+(-[a-z0-9]+)*$/;
/** A catalog's version (src/main/catalog.ts' CATALOG_VERSION). */
const CATALOG_VERSION = /^\d{8}T\d{6}Z-[0-9a-f]{12}$/;
/** A version as the app's package.json has it. */
const VERSION = /^\d{1,4}\.\d{1,4}\.\d{1,4}(-[0-9A-Za-z.-]{1,32})?$/;
const PLATFORMS = ["darwin", "win32", "linux"] as const;
export type OutcomePlatform = (typeof PLATFORMS)[number];

/** One site's outcome, as a request says it. */
export interface OutcomeAsked {
  siteId: string;
  /** The catalog's version the site ran from: null for an app with none. */
  catalog: string | null;
  kind: OutcomeKind;
  /** For an outcome that made no account; null otherwise. */
  category: ProblemCategory | null;
  reason: string | null;
}

/** What a request says: the app, whether its runs are test runs, and its outcomes. */
export interface OutcomesAsked {
  app: { version: string; platform: OutcomePlatform };
  test: boolean;
  outcomes: OutcomeAsked[];
}

/**
 * `text` as a reason is kept, whatever the app took out already: one line of at most REASON_LENGTH
 * characters, with no control characters, text in double quotes (a page's words, a value typed), email
 * address, link's path or query, or run of 4 digits or more (a code, a ZIP, an amount) in it.
 */
export function cleanReason(text: string): string {
  const line = text
    .replace(/[\u0000-\u001f\u007f-\u009f]+/g, " ")
    // A link's scheme and host: what follows may be someone's.
    .replace(/\b([a-z][a-z0-9+.-]*):\/\/([^\s/?#"'<>]*@)?([^\s/?#"'<>:]+)[^\s"'<>]*/gi, (_, scheme: string, _user: string, host: string) => `${scheme.toLowerCase()}://${host.toLowerCase()}`)
    .replace(/[A-Za-z0-9._%+-]+(@|%40)[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, "<email>")
    // Quoted: what a page said, or a value typed into it. Not between single quotes, which are as often apostrophes.
    .replace(/"[^"]*"|“[^”]*”/g, (quote) => `${quote[0]}…${quote[quote.length - 1]}`)
    .replace(/\d{4,}/g, "<number>")
    .replace(/\s+/g, " ")
    .trim();
  return line.length > REASON_LENGTH ? `${line.slice(0, REASON_LENGTH - 1)}…` : line;
}

/**
 * The outcomes a body asks to record, or null for one that isn't: the app's `version` and
 * `platform`, whether its runs are `test` runs, and 1 to OUTCOMES_PER_REQUEST `outcomes`, each a
 * site's id, its catalog's version (or null), its kind, and for a kind that made no account, its
 * category and reason (a reason up to REASON_LENGTH, made safe by cleanReason).
 */
export function outcomesOf(body: Record<string, unknown> | undefined): OutcomesAsked | null {
  const { app, test, outcomes } = body ?? {};
  if (!app || typeof app !== "object" || Array.isArray(app)) return null;
  const { version, platform } = app as Record<string, unknown>;
  if (typeof version !== "string" || !VERSION.test(version) || !PLATFORMS.includes(platform as OutcomePlatform)) return null;
  if (test !== undefined && typeof test !== "boolean") return null;
  if (!Array.isArray(outcomes) || !outcomes.length || outcomes.length > OUTCOMES_PER_REQUEST) return null;
  const asked: OutcomeAsked[] = [];
  for (const outcome of outcomes as unknown[]) {
    if (!outcome || typeof outcome !== "object" || Array.isArray(outcome)) return null;
    const { siteId, catalog, kind, category, reason } = outcome as Record<string, unknown>;
    if (typeof siteId !== "string" || siteId.length > 80 || !SITE_ID.test(siteId)) return null;
    if (catalog !== undefined && catalog !== null && !(typeof catalog === "string" && CATALOG_VERSION.test(catalog))) return null;
    if (!OUTCOME_KINDS.includes(kind as OutcomeKind)) return null;
    const made = kind === "made" || kind === "account-exists" || kind === "ready";
    if (made ? category !== undefined && category !== null : !PROBLEM_CATEGORIES.includes(category as ProblemCategory)) return null;
    if (reason !== undefined && reason !== null && (typeof reason !== "string" || reason.length > REASON_LENGTH * 2)) return null;
    const line = !made && typeof reason === "string" ? cleanReason(reason) : "";
    asked.push({ siteId, catalog: typeof catalog === "string" ? catalog : null, kind: kind as OutcomeKind, category: made ? null : (category as ProblemCategory), reason: line || null });
  }
  return { app: { version, platform: platform as OutcomePlatform }, test: test === true, outcomes: asked };
}

/** A reason a site kept: when, what kind and category, the line, and the app and catalog it came from. */
export interface OutcomeSample {
  at: string;
  kind: OutcomeKind;
  category: ProblemCategory;
  reason: string | null;
  appVersion: string;
  platform: OutcomePlatform;
  catalog: string | null;
}

/** How many of a site's runs ended each way. */
export interface OutcomeCounts {
  made: number;
  exists: number;
  /** Hard-pull applications filled for the user to submit. */
  ready: number;
  skipped: number;
  failed: number;
  needsYou: number;
}

/** A DAY#<day>#SITE#<siteId> item: a site's counts for a UTC day, its problems' categories, and a few of its latest reasons. */
export interface OutcomeDay extends OutcomeCounts {
  siteId: string;
  day: string;
  /** Its problems, by category. */
  categories: Partial<Record<ProblemCategory, number>>;
  samples: OutcomeSample[];
  /** The latest outcome's time, and the catalog it came from. */
  lastAt: string;
  lastCatalog: string | null;
}

/** Which count each kind adds to. */
const COUNT_OF: Record<OutcomeKind, keyof OutcomeCounts> = { made: "made", "account-exists": "exists", ready: "ready", skipped: "skipped", failed: "failed", "needs-you": "needsYou" };
const COUNTS = ["made", "exists", "ready", "skipped", "failed", "needsYou"] as const satisfies readonly (keyof OutcomeCounts)[];
const categoryName = (category: ProblemCategory) => `category_${category}`;
const sampleName = (slot: number) => `sample${slot}`;

/** The slot a reason is kept in: the same reason always the same one (FNV-1a of its category and line). */
export function sampleSlot(category: string, reason: string | null): number {
  let hash = 0x811c9dc5;
  for (const char of `${category}|${reason ?? ""}`) hash = Math.imul(hash ^ char.charCodeAt(0), 0x01000193) >>> 0;
  return hash % SAMPLE_SLOTS;
}

/** One site's day as a request adds it: its counts and categories, and the samples by slot (the request's last of each). */
export interface OutcomeAddition {
  siteId: string;
  counts: OutcomeCounts;
  categories: Partial<Record<ProblemCategory, number>>;
  samples: Map<number, OutcomeSample>;
  lastCatalog: string | null;
}

/** A request's outcomes grouped by site, as each site's day is added to (one update a site). */
export function additionsOf(asked: OutcomesAsked, at: string): OutcomeAddition[] {
  const bySite = new Map<string, OutcomeAddition>();
  for (const outcome of asked.outcomes) {
    const addition: OutcomeAddition = bySite.get(outcome.siteId) ?? { siteId: outcome.siteId, counts: { made: 0, exists: 0, ready: 0, skipped: 0, failed: 0, needsYou: 0 }, categories: {}, samples: new Map(), lastCatalog: null };
    bySite.set(outcome.siteId, addition);
    addition.counts[COUNT_OF[outcome.kind]]++;
    addition.lastCatalog = outcome.catalog ?? addition.lastCatalog;
    if (!outcome.category) continue;
    addition.categories[outcome.category] = (addition.categories[outcome.category] ?? 0) + 1;
    addition.samples.set(sampleSlot(outcome.category, outcome.reason), { at, kind: outcome.kind, category: outcome.category, reason: outcome.reason, appVersion: asked.app.version, platform: asked.app.platform, catalog: outcome.catalog });
  }
  return [...bySite.values()];
}

/** The site outcomes in the table: what the routes read and write of them. */
export interface SiteOutcomes {
  /**
   * Counts `count` outcomes against the account's day (OUTCOMES_PER_DAY), then adds each site's to
   * its day (one update a site, made where it is the day's first): "limit" where the account's day
   * has no room for them, and nothing is added.
   */
  record(userId: string, test: boolean, additions: OutcomeAddition[], count: number, at: Date): Promise<"written" | "limit">;
  /** Every site's days from `from` (YYYY-MM-DD) on, customers' or the test runs'. */
  days(test: boolean, from: string): Promise<OutcomeDay[]>;
}

/** What the table is sent through: the document client, or a test's stand-in. */
export interface Sender {
  send(command: QueryCommand | UpdateCommand): Promise<unknown>;
}

/** The UTC day of `at` (YYYY-MM-DD). */
export const dayOf = (at: Date) => at.toISOString().slice(0, 10);
/** The UTC day `days` before `at`'s. */
export const daysBefore = (at: Date, days: number) => dayOf(new Date(Date.UTC(at.getUTCFullYear(), at.getUTCMonth(), at.getUTCDate() - days)));
/** When the UTC day after `at`'s starts: when an account's day of outcomes has room again. */
export const nextDayOf = (at: Date) => new Date(Date.UTC(at.getUTCFullYear(), at.getUTCMonth(), at.getUTCDate() + 1)).toISOString().replace(/\.\d{3}Z$/, "Z");
/** When an item of `day` goes (expiresAt, seconds): OUTCOME_DAYS after its day ends. */
const goneAfter = (day: string, days: number) => Math.floor((Date.parse(`${day}T00:00:00Z`) + (days + 1) * DAY_MS) / 1000);

/** The update that adds `addition` to its site's day: counts and categories added, the latest's time and catalog, its samples in their slots. */
export function additionUpdate(tableName: string, test: boolean, day: string, addition: OutcomeAddition, at: string): ConstructorParameters<typeof UpdateCommand>[0] {
  const names: Record<string, string> = { "#site": "siteId", "#day": "day", "#lastAt": "lastAt", "#gone": "expiresAt" };
  const values: Record<string, unknown> = { ":site": addition.siteId, ":day": day, ":at": at, ":gone": goneAfter(day, OUTCOME_DAYS) };
  const sets = ["#site = :site", "#day = :day", "#lastAt = :at", "#gone = :gone"];
  if (addition.lastCatalog) {
    names["#catalog"] = "lastCatalog";
    values[":catalog"] = addition.lastCatalog;
    sets.push("#catalog = :catalog");
  }
  for (const [slot, sample] of addition.samples) {
    names[`#s${slot}`] = sampleName(slot);
    values[`:s${slot}`] = sample;
    sets.push(`#s${slot} = :s${slot}`);
  }
  const adds: string[] = [];
  COUNTS.forEach((count, i) => {
    if (!addition.counts[count]) return;
    names[`#k${i}`] = count;
    values[`:k${i}`] = addition.counts[count];
    adds.push(`#k${i} :k${i}`);
  });
  PROBLEM_CATEGORIES.forEach((category, i) => {
    const added = addition.categories[category];
    if (!added) return;
    names[`#c${i}`] = categoryName(category);
    values[`:c${i}`] = added;
    adds.push(`#c${i} :c${i}`);
  });
  return {
    TableName: tableName,
    Key: outcomeKey(test, day, addition.siteId),
    UpdateExpression: `SET ${sets.join(", ")}${adds.length ? ` ADD ${adds.join(", ")}` : ""}`,
    ExpressionAttributeNames: names,
    ExpressionAttributeValues: values,
  };
}

/** A day's item as read, made safe to count: numbers where counts are, the samples the slots hold. */
export function outcomeDayOf(item: Record<string, unknown>): OutcomeDay | null {
  const { siteId, day } = item;
  if (typeof siteId !== "string" || typeof day !== "string") return null;
  const number = (value: unknown) => (Number.isFinite(Number(value)) && Number(value) > 0 ? Number(value) : 0);
  const categories: OutcomeDay["categories"] = {};
  for (const category of PROBLEM_CATEGORIES) if (number(item[categoryName(category)])) categories[category] = number(item[categoryName(category)]);
  const samples: OutcomeSample[] = [];
  for (let slot = 0; slot < SAMPLE_SLOTS; slot++) {
    const sample = item[sampleName(slot)] as Partial<OutcomeSample> | undefined;
    if (sample && typeof sample.at === "string" && OUTCOME_KINDS.includes(sample.kind as OutcomeKind) && PROBLEM_CATEGORIES.includes(sample.category as ProblemCategory)) {
      samples.push({ at: sample.at, kind: sample.kind!, category: sample.category!, reason: typeof sample.reason === "string" ? sample.reason : null, appVersion: String(sample.appVersion ?? ""), platform: PLATFORMS.includes(sample.platform as OutcomePlatform) ? sample.platform! : "darwin", catalog: typeof sample.catalog === "string" ? sample.catalog : null });
    }
  }
  return { siteId, day, made: number(item.made), exists: number(item.exists), ready: number(item.ready), skipped: number(item.skipped), failed: number(item.failed), needsYou: number(item.needsYou), categories, samples, lastAt: String(item.lastAt ?? ""), lastCatalog: typeof item.lastCatalog === "string" ? item.lastCatalog : null };
}

/** The site outcomes in DynamoDB table `tableName`. */
export function tableSiteOutcomes(tableName: string, client: Sender = DynamoDBDocumentClient.from(new DynamoDBClient({}), { marshallOptions: { removeUndefinedValues: true } })): SiteOutcomes {
  return {
    async record(userId, test, additions, count, at) {
      const day = dayOf(at);
      try {
        await client.send(
          new UpdateCommand({
            TableName: tableName,
            Key: outcomeLimitKey(userId, day),
            UpdateExpression: "SET #gone = :gone ADD #count :count",
            ConditionExpression: "attribute_not_exists(#count) OR #count <= :room",
            ExpressionAttributeNames: { "#count": "count", "#gone": "expiresAt" },
            ExpressionAttributeValues: { ":gone": goneAfter(day, 1), ":count": count, ":room": OUTCOMES_PER_DAY - count },
          }),
        );
      } catch (err) {
        if (err instanceof ConditionalCheckFailedException) return "limit";
        throw err;
      }
      const stamp = at.toISOString().replace(/\.\d{3}Z$/, "Z");
      // Each site's day on its own: a site added twice at once adds both (ADD), whichever lands first.
      await Promise.all(additions.map((addition) => client.send(new UpdateCommand(additionUpdate(tableName, test, day, addition, stamp)))));
      return "written";
    },
    async days(test, from) {
      const days: OutcomeDay[] = [];
      let start: Record<string, unknown> | undefined;
      do {
        const page = (await client.send(
          new QueryCommand({
            TableName: tableName,
            KeyConditionExpression: "PK = :pk AND SK >= :from",
            ExpressionAttributeValues: { ":pk": test ? TEST_OUTCOMES : SITE_OUTCOMES, ":from": `DAY#${from}` },
            ...(start ? { ExclusiveStartKey: start } : {}),
          }),
        )) as { Items?: Record<string, unknown>[]; LastEvaluatedKey?: Record<string, unknown> };
        for (const item of page.Items ?? []) {
          const read = outcomeDayOf(item);
          if (read) days.push(read);
        }
        start = page.LastEvaluatedKey;
      } while (start);
      return days;
    },
  };
}

/** The site outcomes in the table the infrastructure names (TABLE_NAME), made at the first call. */
let fromEnvironment: SiteOutcomes | undefined;
export function siteOutcomesFromEnvironment(env: NodeJS.ProcessEnv = process.env): SiteOutcomes {
  if (fromEnvironment) return fromEnvironment;
  if (!env.TABLE_NAME) throw new Error("TABLE_NAME isn't set: the infrastructure gives it to every function that reads the table");
  fromEnvironment = tableSiteOutcomes(env.TABLE_NAME);
  return fromEnvironment;
}

// The owner's panel.

/** A site as the owner's Site problems panel shows it (docs/api-contract.md, GET /admin/runs?view=sites). */
export interface SiteProblem {
  siteId: string;
  /** Its runs' outcomes over the last WEEK_DAYS, the last RECENT_DAYS, and the days of the 30 before those (its usual). */
  week: OutcomeCounts;
  recent: OutcomeCounts;
  usual: OutcomeCounts;
  /** The share of its runs that worked: made an account or found one, or filled an application for the user to submit (null for none): recently, and usually. */
  recentRate: number | null;
  usualRate: number | null;
  /** Whether its recent runs went CHANGE_DROP or more worse than its usual. */
  changed: boolean;
  /** The week's problems by category, most first. */
  categories: { category: ProblemCategory; count: number }[];
  /** The week's latest reasons, newest first. */
  samples: OutcomeSample[];
  /** When its latest problem was, this week, and the catalog its latest run came from. */
  lastProblemAt: string | null;
  lastCatalog: string | null;
}

export interface SiteProblems {
  /** Whether these are test runs' outcomes, and the first day read. */
  test: boolean;
  since: string;
  days: number;
  /** Over the days read: how many sites ran, and how their runs ended. */
  totals: OutcomeCounts & { sites: number };
  /** The sites that changed, those whose recent runs went worse than usual the most first; then those with the week's most failures. */
  sites: SiteProblem[];
}

const zero = (): OutcomeCounts => ({ made: 0, exists: 0, ready: 0, skipped: 0, failed: 0, needsYou: 0 });
const add = (to: OutcomeCounts, from: OutcomeCounts) => {
  for (const count of COUNTS) to[count] += from[count];
};
const runsOf = (counts: OutcomeCounts) => COUNTS.reduce((sum, count) => sum + counts[count], 0);
/** A site's failures: what kept it from running (a bot wall, an anti-spam list) and what failed. */
export const failuresOf = (counts: OutcomeCounts) => counts.failed + counts.skipped;
/** The share of runs that worked: an account made or found, or a hard-pull application filled for the user to submit. */
const rateOf = (counts: OutcomeCounts) => (runsOf(counts) ? (counts.made + counts.exists + counts.ready) / runsOf(counts) : null);

/**
 * The owner's panel from the days read (`days`, from OUTCOME_DAYS ago on), as of `now`: each site
 * with a problem this week, or whose recent runs went worse than its usual (changed), ranked.
 */
export function siteProblemsOf(days: readonly OutcomeDay[], now: Date, test: boolean): SiteProblems {
  const since = daysBefore(now, OUTCOME_DAYS - 1);
  const recentFrom = daysBefore(now, RECENT_DAYS - 1);
  const weekFrom = daysBefore(now, WEEK_DAYS - 1);
  const totals = { ...zero(), sites: 0 };
  type Read = { week: OutcomeCounts; recent: OutcomeCounts; usual: OutcomeCounts; categories: Map<ProblemCategory, number>; samples: OutcomeSample[]; lastAt: string; lastCatalog: string | null };
  const bySite = new Map<string, Read>();
  for (const day of days) {
    if (day.day < since) continue;
    const site: Read = bySite.get(day.siteId) ?? { week: zero(), recent: zero(), usual: zero(), categories: new Map(), samples: [], lastAt: "", lastCatalog: null };
    bySite.set(day.siteId, site);
    add(totals, day);
    add(day.day >= recentFrom ? site.recent : site.usual, day);
    if (day.lastAt > site.lastAt) {
      site.lastAt = day.lastAt;
      site.lastCatalog = day.lastCatalog ?? site.lastCatalog;
    }
    if (day.day < weekFrom) continue;
    add(site.week, day);
    for (const [category, count] of Object.entries(day.categories) as [ProblemCategory, number][]) site.categories.set(category, (site.categories.get(category) ?? 0) + count);
    site.samples.push(...day.samples);
  }
  totals.sites = bySite.size;
  const sites: SiteProblem[] = [];
  for (const [siteId, site] of bySite) {
    const recentRate = rateOf(site.recent);
    const usualRate = rateOf(site.usual);
    const changed = recentRate !== null && usualRate !== null && runsOf(site.recent) >= CHANGE_RECENT_RUNS && runsOf(site.usual) >= CHANGE_USUAL_RUNS && usualRate - recentRate >= CHANGE_DROP;
    const problems = failuresOf(site.week) + site.week.needsYou;
    if (!changed && !problems) continue;
    const samples = site.samples.sort((a, b) => b.at.localeCompare(a.at)).slice(0, SAMPLE_SLOTS);
    sites.push({
      siteId,
      week: site.week,
      recent: site.recent,
      usual: site.usual,
      recentRate,
      usualRate,
      changed,
      categories: [...site.categories].map(([category, count]) => ({ category, count })).sort((a, b) => b.count - a.count || a.category.localeCompare(b.category)),
      samples,
      lastProblemAt: samples[0]?.at ?? null,
      lastCatalog: site.lastCatalog,
    });
  }
  const drop = (site: SiteProblem) => (site.changed ? site.usualRate! - site.recentRate! : 0);
  sites.sort((a, b) => Number(b.changed) - Number(a.changed) || drop(b) - drop(a) || failuresOf(b.week) - failuresOf(a.week) || b.week.needsYou - a.week.needsYou || a.siteId.localeCompare(b.siteId));
  return { test, since, days: OUTCOME_DAYS, totals, sites: sites.slice(0, PROBLEM_SITES) };
}
