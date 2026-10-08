import { DEEP, type Cdp } from "../cdp";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** Clicks the first visible link whose text or title matches: NCL's account menu is links, not buttons. */
async function clickLink(cdp: Cdp, text: RegExp, timeoutMs = 15_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const id = await cdp.evaluate<string | null>(`(() => {
      ${DEEP}
      const re = new RegExp(${JSON.stringify(text.source)}, ${JSON.stringify(text.flags)});
      const a = deepAll("a").find(a => a.getClientRects().length > 0 && [a.innerText.trim(), a.title, a.getAttribute("aria-label") || ""].some(t => re.test(t)));
      return a ? (a.dataset.pqId ??= "pq" + Math.random().toString(36).slice(2, 10)) : null;
    })()`);
    if (id) return cdp.click(`[data-pq-id="${id}"]`);
    await cdp.sleep(300);
  }
  throw new Error(`Couldn't find the "${text.source}" link`);
}

/** The sign-up boxes the site's login-register app validates as required. */
const REQUIRED = ["firstName", "lastName", "dateOfBirth", "phoneNumber", "emailUsername", "password"];

/** The site's password rule ("Must be between 5 and 12 characters long with no spaces"). */
const PASSWORD_RULE = /^\S{5,12}$/;

/**
 * Norwegian Cruise Line has no sign-up address: the header's Login link opens a sign-in panel,
 * whose "Register" link swaps in the sign-up form (name, date of birth, phone, email, password,
 * an optional Latitudes Rewards number, a marketing email box left as it is), ending in its own
 * "Register" button, which creates the account ("Your NCL account has been successfully
 * created"). No field is marked required and its password rule is stricter than most.
 */
export default {
  kind: "signup",
  id: "norwegian-cruise-line-signup",
  name: "Norwegian Cruise Line",
  startUrl: "https://www.ncl.com/",
  allowedDomains: ["ncl.com"],
  async fill(ctx) {
    await clickLink(ctx.cdp, /^log ?in$/i);
    await clickLink(ctx.cdp, /^register$/i);
    await ctx.cdp.waitFor('input[name="firstName"]', 15_000);
    // Marked here as the site's script treats them (its validators require each one), so one
    // the profile can't answer goes to the user rather than being refused after the click.
    await ctx.cdp.evaluate(`(() => {
      ${DEEP}
      for (const name of ${JSON.stringify(REQUIRED)}) deepOne('input[name="' + name + '"]')?.setAttribute("aria-required", "true");
    })()`);
    // The site takes only passwords of 5 to 12 characters without spaces; another saved one
    // would be refused, so the user picks one for this site.
    const fits = PASSWORD_RULE.test(ctx.profile.accountPassword);
    if (!fits) ctx.log("Norwegian Cruise Line takes only passwords of 5 to 12 characters with no spaces, and your saved password isn't one, so choose one for this site");
    const run = fits ? ctx : { ...ctx, profile: { ...ctx.profile, accountPassword: "" } };
    // One form, so there is never a button to advance with.
    return fillSteps(run, { next: /(?!)/, submit: /^register$/i, signUp: true, maxSteps: 2 });
  },
} satisfies SignupAdapter;
