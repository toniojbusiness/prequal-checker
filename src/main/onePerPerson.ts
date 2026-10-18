import type { YoloState } from "../shared/types";
import type { Platform } from "./platforms";

/**
 * Platforms that keep one account per person, not per email address: their sites look the person
 * up (phone, name and date of birth) and refuse a second account for them under another address,
 * often without saying why. On 2026-10-17 a second profile with the main profile's date of birth
 * had every create refused on all 6 Xponential studios, the 4 Cornerstone stores, the 3 Expedia
 * classic sites and both A&F stores, across the whole run, where the main profile had made each.
 */
export const ONE_PER_PERSON_PLATFORMS: ReadonlySet<string> = new Set(["xponential", "cornerstone", "expedia-classic", "anf-join"]);

/**
 * A site's refusal that says the person, not the address, has an account already: Bloomingdale's
 * "Please use a different phone number", Windstar's "claimed by a different guest", the Red Cross's
 * "matches an existing blood donor account", Enterprise's "we already have a profile for you".
 */
export const PERSON_HAS_ACCOUNT = /\buse a different phone number\b|\bclaimed by a different (guest|member|customer|user)\b|\bmatches an existing [\w ]{0,30}\baccount\b|\bwe already have a profile for you\b|\bphone number (is )?already (in use|registered|associated|on file)\b|\b(an )?account (already )?exists for this (person|phone number|member)\b/i;

/** Another profile on this computer, with the sites it has an account on, by id. */
export interface OtherProfile {
  name: string;
  accounts: readonly string[];
}

/**
 * Whether a sign-up's run that didn't make the account (`state` failed or needs-user) leaves its
 * site out for this profile, as the person has an account there already, and why in the user's
 * words; null otherwise. Either the site says so (PERSON_HAS_ACCOUNT), or it keeps one account
 * per person (ONE_PER_PERSON_PLATFORMS) and another profile here (`others`, read only when asked)
 * has an account on it, or on another site of its platform (`platformSites`). A site left out so
 * isn't run again for the profile, nor retried at the end of a run.
 */
export function personSkip(
  site: { id: string; platform: Platform },
  run: { state: YoloState; reason: string },
  others: () => readonly OtherProfile[],
  platformSites: readonly string[] = [],
): string | null {
  if (run.state !== "failed" && run.state !== "needs-user") return null;
  const says = PERSON_HAS_ACCOUNT.test(run.reason);
  const perPerson = site.platform.shared && ONE_PER_PERSON_PLATFORMS.has(site.platform.id);
  if (!says && !perPerson) return null;
  const ids = new Set([site.id, ...(perPerson ? platformSites : [])]);
  const other = others().find((o) => o.accounts.some((id) => ids.has(id)));
  if (!says && !other) return null;
  return `This person already has an account here (another profile${other ? `, ${other.name}` : ""}), and the site allows one per person, so it is skipped for this profile.`;
}
