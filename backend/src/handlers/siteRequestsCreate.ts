import type { APIGatewayProxyEventV2WithJWTAuthorizer } from "aws-lambda";
import { checkedAccount } from "../lib/accountCheck.ts";
import { type Accounts, accountsFromEnvironment } from "../lib/accounts.ts";
import { settled } from "../lib/deviceRoutes.ts";
import { json, jsonBody, route, timestamp } from "../lib/http.ts";
import { log as defaultLog, type Log } from "../lib/log.ts";
import { NAME_LENGTH, nextRequestAt, NOTE_LENGTH, recentRequests, SITE_REQUESTS_PER_DAY, siteRequestOf, type SiteRequests, siteRequestsFromEnvironment, URL_LENGTH } from "../lib/siteRequests.ts";

/** What the route is given: the clock, the table's site requests and the log. Tests give their own. */
export interface SiteRequestOptions {
  now?: () => Date;
  requests?: () => SiteRequests;
  log?: Log;
}

/**
 * POST /site-requests {name, url, note} (docs/api-contract.md), behind the account checks: the
 * account asks for a site to be added (siteRequests.ts), up to SITE_REQUESTS_PER_DAY a day (429
 * site_requests_limit past them, with when it may ask again). Asking again for a site's domain
 * changes the account's request of it, so a domain counts each account once; it still counts
 * against the day's. Its name, address and note, when, and the account are kept: never anything
 * of a profile.
 */
export function createHandler(accounts: () => Accounts, options: SiteRequestOptions = {}) {
  const now = options.now ?? (() => new Date());
  const requests = options.requests ?? siteRequestsFromEnvironment;
  const log = options.log ?? defaultLog;
  return route<APIGatewayProxyEventV2WithJWTAuthorizer>(
    checkedAccount(
      accounts,
      async ({ event, caller, record }) => {
        const asked = siteRequestOf(jsonBody(event));
        if (!asked) return json(400, { error: "bad_request", message: `The body is {"name": "<the site's name, up to ${NAME_LENGTH} characters>", "url": "<its address, http or https, up to ${URL_LENGTH}>", "note": "<optional, up to ${NOTE_LENGTH}>"}` });
        const table = requests();
        return settled(async (round) => {
          const current = round === 0 ? record : await accounts().record(caller.userId);
          const at = now();
          const recent = recentRequests(current.account?.recentSiteRequests, at);
          const next = nextRequestAt(recent);
          if (next) {
            log.info("site requests limit reached", { perDay: SITE_REQUESTS_PER_DAY });
            return json(429, { error: "site_requests_limit", perDay: SITE_REQUESTS_PER_DAY, nextRequestAt: next, message: `An account may suggest ${SITE_REQUESTS_PER_DAY} sites a day` });
          }
          const stamp = timestamp(at);
          const seen = await table.request(asked.domain, caller.userId);
          const outcome = await table.suggest(caller.userId, { asked, at: stamp, seen, version: Number(current.account?.version ?? 0), recent: [...recent, stamp] });
          if (outcome === "conflict") return "conflict";
          log.info("site requested", { again: !!seen });
          return json(201, { request: { name: asked.name, url: asked.url, domain: asked.domain, note: asked.note, at: stamp }, again: !!seen, left: SITE_REQUESTS_PER_DAY - recent.length - 1 });
        });
      },
      { now },
    ),
  );
}

export const handler = createHandler(accountsFromEnvironment);
