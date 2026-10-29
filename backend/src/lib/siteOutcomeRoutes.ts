import type { APIGatewayProxyEventV2WithJWTAuthorizer } from "aws-lambda";
import { type Accounts, accountsFromEnvironment } from "./accounts.ts";
import { callerOf } from "./caller.ts";
import { json, jsonBody, route } from "./http.ts";
import { log as defaultLog, type Log } from "./log.ts";
import { additionsOf, daysBefore, nextDayOf, OUTCOME_DAYS, OUTCOMES_PER_DAY, OUTCOMES_PER_REQUEST, outcomesOf, REASON_LENGTH, type SiteOutcomes, siteOutcomesFromEnvironment, siteProblemsOf } from "./siteOutcomes.ts";
import { agreesToOutcomes, SITE_OUTCOMES_TERMS } from "./terms.ts";
import { ownerRoute } from "./testers.ts";

/**
 * The routes of site outcomes (siteOutcomes.ts): the app's, which the problem reports' function
 * serves (reportsCreate.ts), and the owner's panel's, which the Runs panel's function serves
 * (adminRuns.ts) as GET /admin/runs?view=sites. Neither has a function or route of its own: the
 * stack's resources are few (docs/deployment.md).
 */
export const OUTCOMES_ROUTE = "POST /site-outcomes";

/** The most a request's body may be, in bytes: OUTCOMES_PER_REQUEST outcomes with room to spare. */
export const OUTCOMES_BYTES = 64 * 1024;

const BODY = `The body is {"app": {"version", "platform"}, "test": <true for a test run's>, "outcomes": [<1 to ${OUTCOMES_PER_REQUEST} {"siteId", "catalog": "<the catalog's version>" | null, "kind": "made" | "account-exists" | "skipped" | "failed" | "needs-you", "category": "<for a kind that made no account>", "reason": "<up to ${REASON_LENGTH} characters>"}>]}`;

/** What the routes are given: the clock, the accounts (POST /site-outcomes reads the caller's terms), the outcomes and the log. Tests give their own. */
export interface OutcomeRouteOptions {
  now?: () => Date;
  accounts?: () => Accounts;
  outcomes?: () => SiteOutcomes;
  log?: Log;
}

/**
 * POST /site-outcomes {app, test, outcomes} (docs/api-contract.md): a customer's app says how its
 * runs' sites ended, a few at a time. Token, nothing more, and from any app version (no 426): it
 * names no account, profile or run, and its outcomes are added into each site's counts for the day
 * (siteOutcomes.ts). Only from an account that accepted the privacy policy that says they are sent
 * (SITE_OUTCOMES_TERMS or later; 403 site_outcomes_not_agreed otherwise, which an app from before
 * it gets, and drops). Up to OUTCOMES_PER_REQUEST a request and OUTCOMES_PER_DAY an account a UTC day
 * (429 site_outcomes_limit). Its reasons are written nowhere but their sites' days: never to the log.
 */
export function outcomesHandler(options: OutcomeRouteOptions = {}) {
  const now = options.now ?? (() => new Date());
  const outcomes = options.outcomes ?? siteOutcomesFromEnvironment;
  const accounts = options.accounts ?? accountsFromEnvironment;
  const log = options.log ?? defaultLog;
  return route<APIGatewayProxyEventV2WithJWTAuthorizer>(
    async (event) => {
      const caller = callerOf(event);
      if ("statusCode" in caller) return caller;
      const size = event.body ? (event.isBase64Encoded ? Math.floor((event.body.length * 3) / 4) : Buffer.byteLength(event.body)) : 0;
      if (size > OUTCOMES_BYTES) return json(413, { error: "outcomes_too_large", maxBytes: OUTCOMES_BYTES, message: `A request may be up to ${OUTCOMES_BYTES / 1024} KB` });
      const asked = outcomesOf(jsonBody(event));
      if (!asked) return json(400, { error: "bad_request", message: BODY });
      if (!agreesToOutcomes((await accounts().account(caller.userId))?.termsVersion)) {
        return json(403, { error: "site_outcomes_not_agreed", from: SITE_OUTCOMES_TERMS, message: `Site outcomes are taken from an account that accepted the terms ${SITE_OUTCOMES_TERMS} or later` });
      }
      const at = now();
      const additions = additionsOf(asked, at.toISOString().replace(/\.\d{3}Z$/, "Z"));
      if ((await outcomes().record(caller.userId, asked.test, additions, asked.outcomes.length, at)) === "limit") {
        log.info("site outcomes limit reached", { test: asked.test });
        return json(429, { error: "site_outcomes_limit", perDay: OUTCOMES_PER_DAY, nextAt: nextDayOf(at), message: "That's the most site outcomes for today: the app sends them again tomorrow" });
      }
      log.info("site outcomes recorded", { outcomes: asked.outcomes.length, sites: additions.length, test: asked.test, version: asked.app.version, platform: asked.app.platform });
      return json(202, { accepted: asked.outcomes.length });
    },
    log,
    // Any version's: an outcome says the same from an older app.
    null,
  );
}

/**
 * GET /admin/runs?view=sites[&test=true] (docs/api-contract.md), the owner's alone: the Site
 * problems panel, from every site's days of the last OUTCOME_DAYS (a query of their partition, not
 * the whole table): the sites whose recent runs went worse than their usual, then those failing
 * most this week, each with its counts, problems by category and latest reasons. Customers' runs,
 * or with `test=true` the test runs'.
 */
export function siteProblemsHandler(accounts: () => Accounts, options: OutcomeRouteOptions = {}) {
  const now = options.now ?? (() => new Date());
  const outcomes = options.outcomes ?? siteOutcomesFromEnvironment;
  const log = options.log ?? defaultLog;
  return route<APIGatewayProxyEventV2WithJWTAuthorizer>(
    ownerRoute(
      accounts,
      async ({ event }) => {
        const test = event.queryStringParameters?.test === "true";
        const at = now();
        return json(200, siteProblemsOf(await outcomes().days(test, daysBefore(at, OUTCOME_DAYS - 1)), at, test));
      },
      { now, log },
    ),
    log,
  );
}
