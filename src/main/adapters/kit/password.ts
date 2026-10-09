import type { Profile } from "../../../shared/types";
import type { AdapterContext } from "../types";

/**
 * The context to fill a sign-up with, given the site's password rule (read from its scripts or
 * the box's pattern): `ctx` itself when the saved password fits it, else a copy without the saved
 * password, so the site's password boxes go to the user rather than take one the site refuses.
 * `takes` is the site's rule in words, as the log tells it: "Lids takes only passwords of 8 to 20
 * characters". A rule can be a function where a pattern can't say it (PVH's: no character more
 * than 4 times, and not the email).
 */
export function withPasswordRule(ctx: AdapterContext, rule: RegExp | ((password: string, profile: Profile) => boolean), takes: string): AdapterContext {
  const { accountPassword } = ctx.profile;
  // Without a saved password, the boxes go to the user anyway.
  if (!accountPassword || (typeof rule === "function" ? rule(accountPassword, ctx.profile) : rule.test(accountPassword))) return ctx;
  ctx.log(`${takes}, and your saved password isn't one, so choose one for this site`);
  return { ...ctx, profile: { ...ctx.profile, accountPassword: "" } };
}
