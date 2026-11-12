import type { Adapter, SignupAdapter, SiteAsk } from "./adapters/types";

/**
 * What a site needs beyond its form, from its own definition, so from wherever the site was
 * loaded: the code or link its `emailed` declaration names (`emailed.link` for a link), and its
 * `asks`, for what real runs found that no declaration shows. scripts/check-sites.mjs fails the
 * build where a site's file shows more (a code box marked `emailed: true`, a government ID
 * question, a test run that emails) than these say.
 */
export function siteAsks(adapter: Adapter): SiteAsk[] {
  const asks = new Set<SiteAsk>(adapter.kind === "signup" ? adapter.asks : []);
  if (adapter.emailed) asks.add("link" in adapter.emailed ? "emailed-link" : "emailed-code");
  return [...asks];
}

/**
 * A simple sign-up: a sign-up that asks for no SSN or other government ID and needs no code or
 * link from the user's email to finish the account, so it needs nothing but the profile and an
 * account password. The Simple sign-ups section lists them (they are under Sign-ups too), and its
 * YOLO run takes only them. A CAPTCHA or bot check now and then doesn't make one less simple.
 */
export function isSimpleSignup(adapter: Adapter): boolean {
  return adapter.kind === "signup" && !siteAsks(adapter).length;
}

/**
 * Whether the site can't go far without the profile's SSN: a prequalification, whose soft pull
 * runs on it, or a hard-pull application, which asks it as every credit application does. A YOLO
 * run sets one aside at once, unloaded, while the profile has none.
 */
export function needsSsn(adapter: Adapter): boolean {
  const kind = adapter.kind ?? "prequal";
  return kind === "prequal" || kind === "hardpull";
}

/** What `asks` may list (SiteAsk). */
const SITE_ASKS: readonly SiteAsk[] = ["emailed-code", "emailed-link", "government-id"];

/** A site blocker that is a code the site emails (StepRules.blockers, `emailed: true`). */
const EMAILED_BLOCKER = /\bemailed:\s*true\b/;

/** A government ID question: the global ones' ids (adapters/questions.ts), or the profile's fields they answer from. */
const GOVERNMENT_ID = /\b(ssn|ssnLast4|ssnAuthorization|driversLicense[A-Za-z]*)\b/;

/**
 * What a sign-up's source (its site file, and its family file after it) shows it needs that
 * neither its `emailed` nor its `asks` says, each in words for the build's report
 * (scripts/check-sites.mjs): none when they cover it. Without this, a site whose code box or
 * government ID question only its `fill` shows would be taken for a simple sign-up.
 */
export function undeclaredAsks(adapter: SignupAdapter, source: string): string[] {
  const asks: unknown = adapter.asks ?? [];
  if (!Array.isArray(asks) || asks.some((a) => !SITE_ASKS.includes(a))) return [`asks must list only ${SITE_ASKS.map((a) => `"${a}"`).join(", ")}`];
  const emails = !!adapter.emailed || asks.includes("emailed-code") || asks.includes("emailed-link");
  const problems: string[] = [];
  if (EMAILED_BLOCKER.test(source) && !emails) {
    problems.push('its file or family file has a code box marked `emailed: true`: declare `emailed` with its senders, or `asks: ["emailed-code"]` where none is known');
  }
  if (/\be-?mails?\b/i.test(adapter.testRunSideEffect ?? "") && !emails) {
    problems.push(`its test run ${adapter.testRunSideEffect}: declare \`emailed\` with its senders, or \`asks\` with "emailed-code" or "emailed-link" where none is known`);
  }
  const id = GOVERNMENT_ID.exec(source)?.[1];
  if (id && !asks.includes("government-id")) problems.push(`its file or family file has a government ID question (${id}): add \`asks: ["government-id"]\``);
  return problems;
}
