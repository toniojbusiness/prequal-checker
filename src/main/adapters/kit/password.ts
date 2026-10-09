import { fits, nameOf, savedPasswords, withPassword, type PasswordRule } from "../passwords";
import type { AdapterContext } from "../types";

/**
 * The context to fill a sign-up with, given the site's password rule (read from its scripts or
 * the box's pattern): one that types the first saved password that fits it, in the order main,
 * without special characters, long, long with a special character (Profile.accountPassword and
 * the other three), else one without any, so the site's password boxes go to the user rather than take one the site refuses.
 * `takes` is the site's rule in words, as the log tells it: "Lids takes only passwords of 8 to 20
 * characters". A rule can be a function where a pattern can't say it (PVH's: no character more
 * than 4 times, and not the email). A site with a declared rule never gets another password
 * tried when it turns one down.
 */
export function withPasswordRule(ctx: AdapterContext, rule: PasswordRule, takes: string): AdapterContext {
  const saved = savedPasswords(ctx);
  const ruled = { ...ctx, passwordRule: takes };
  // Without a saved password, the boxes go to the user anyway.
  if (!saved.length) return ruled;
  const chosen = saved.find((p) => fits(rule, p.password, ctx.profile)) ?? null;
  if (chosen && chosen === saved[0]) return withPassword(ruled, saved, chosen);
  if (chosen) ctx.log(`${takes}, and ${nameOf(saved[0]!.variant)} isn't one, so it uses ${nameOf(chosen.variant)}`);
  else ctx.log(`${takes}, and ${saved.length === 1 ? `${nameOf(saved[0]!.variant)} isn't one` : "none of your saved passwords is one"}, so choose one for this site`);
  return withPassword(ruled, saved, chosen);
}
