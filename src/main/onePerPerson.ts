import { msg } from "../shared/i18n";
import type { YoloState } from "../shared/types";
import { PERSON_HAS_ACCOUNT } from "./adapters/accountExists";
import type { Platform } from "./platforms";

/**
 * Platforms that keep one account per person, not per email address: their sites look the person
 * up (phone, name and date of birth) and refuse a second account for them under another address,
 * often without saying why. On 2026-10-17 a second profile with the main profile's date of birth
 * had every create refused on all 6 Xponential studios, the 4 Cornerstone stores, the 3 Expedia
 * classic sites and both A&F stores, across the whole run, where the main profile had made each.
 */
export const ONE_PER_PERSON_PLATFORMS: ReadonlySet<string> = new Set(["xponential", "cornerstone", "expedia-classic", "anf-join"]);

/** Another profile on this computer, with the sites it has an account on, by id. */
export interface OtherProfile {
  name: string;
  accounts: readonly string[];
}

/**
 * Whether a sign-up's run that didn't make the account (`state` failed or needs-user) ends with
 * this person's account already there, and why in the user's words; null otherwise. Either the
 * site says so (PERSON_HAS_ACCOUNT), or it keeps one account per person (ONE_PER_PERSON_PLATFORMS)
 * and another profile here (`others`, read only when asked) has an account on it, or on another
 * site of its platform (`platformSites`). Such a site is done for the profile, its account there
 * (another profile's), not under Needs you nor retried at the end of a run.
 */
export function personAccount(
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
  return other ? msg("Account already exists: this person has one here (another profile, {profile}), and the site allows one per person.", { profile: other.name }) : msg("Account already exists: this person has one here (another profile), and the site allows one per person.");
}
