import { msg } from "../../shared/i18n";
import type { SiteRecord } from "../../shared/types";

/**
 * Page-side: whether the page runs CleanTalk, the anti-spam service of many WordPress and
 * WooCommerce stores: its scripts, its globals, or the hidden boxes it adds to forms.
 */
export const CLEANTALK_ON_PAGE = `(() => !!(window.ctPublic || window.apbctLocalStorage || window.ctPublicFunctions
  || document.querySelector('script[src*="cleantalk" i], script[id*="cleantalk" i], script[id^="ct_public" i], input[name="ct_checkjs"], input[name^="apbct" i], input[name="ct_no_cookie_hidden_field"]')))()`;

/**
 * How long after its page loaded a form on a CleanTalk page is sent, at the soonest: CleanTalk
 * refuses one sent sooner as a bot's ("You submitted too quickly", Kew Labs', Martin Greer's and
 * Specimen Products' on 2026-10-17, each made on another day).
 */
export const CLEANTALK_MIN_MS = 10_000;

/**
 * CleanTalk's refusal of the email address itself, listed as a spam sender: every other CleanTalk
 * site refuses it too, whatever the run does (6 on 2026-10-17, one after another).
 */
export const CLEANTALK_LISTED = /\bsender blacklisted\b|\bblacklisted by cleantalk\b|\bemail (address )?is (in|on) the (cleantalk )?blacklist\b/i;

/** Why a site is left out for a profile CleanTalk lists, in the user's words; `first`, the site that said so. */
export function cleantalkSkip(first: string): string {
  return msg("CleanTalk, the anti-spam service this site uses, lists this profile's email address as a spam sender ({site} said \"Sender blacklisted\"), so its CleanTalk sites are skipped for this profile.", { site: first });
}

/** Whether a reason is cleantalkSkip's. */
export function isCleantalkSkip(reason: string | undefined): boolean {
  return !!reason && /^CleanTalk, the anti-spam service this site uses, lists this profile's email address\b/.test(reason);
}

/**
 * The site a profile's ledger (`records`, by site id) has as the one whose CleanTalk listed its
 * address, by name (`nameOf`), or null where none did: the profile's other CleanTalk sites are
 * skipped from then on.
 */
export function cleantalkListedBy(records: Record<string, SiteRecord>, nameOf: (id: string) => string): string | null {
  const listed = Object.entries(records).filter(([, r]) => isCleantalkSkip(r.skipped)).sort(([, a], [, b]) => a.at.localeCompare(b.at))[0];
  return listed ? (/\((.+) said "Sender blacklisted"\)/.exec(listed[1].skipped!)?.[1] ?? nameOf(listed[0])) : null;
}

/**
 * Whether a run's reason (`reason`, the site `site`'s) leaves the site out for the profile as
 * CleanTalk lists its address, and why (cleantalkSkip): the site said "Sender blacklisted", or the
 * run stopped on a CleanTalk page as another site had. Null otherwise.
 */
export function antiSpamSkip(reason: string, site: string): string | null {
  if (isCleantalkSkip(reason)) return cleantalkSkip(/\((.+) said "Sender blacklisted"\)/.exec(reason)?.[1] ?? site);
  return CLEANTALK_LISTED.test(reason) ? cleantalkSkip(site) : null;
}
