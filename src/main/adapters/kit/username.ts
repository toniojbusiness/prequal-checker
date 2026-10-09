import type { Profile } from "../../../shared/types";
import type { AdapterContext } from "../types";

/**
 * The context to fill a sign-up with, given the site's username rule (read from its scripts):
 * `ctx` itself when the saved username fits it, else a copy without the saved username, so the
 * site's username box goes to the user rather than take one the site refuses. `takes` is the
 * site's rule in words, as the log tells it: "Delta takes only usernames of 6 or more letters and
 * numbers". A rule can be a function where a pattern can't say it.
 */
export function withUsernameRule(ctx: AdapterContext, rule: RegExp | ((username: string, profile: Profile) => boolean), takes: string): AdapterContext {
  const { username } = ctx.profile;
  // Without a saved username, the box goes to the user anyway.
  if (!username || (typeof rule === "function" ? rule(username, ctx.profile) : rule.test(username))) return ctx;
  ctx.log(`${takes}, and your saved username isn't one, so choose one for this site`);
  return { ...ctx, profile: { ...ctx.profile, username: "" } };
}
