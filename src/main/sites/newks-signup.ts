import { withPasswordRule } from "../adapters/kit/password";
import { leave, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { AdapterContext, SignupAdapter } from "../adapters/types";

const BOX = "#favelocation";
const PICK = "ul.loc-results button.fav-loc";

/**
 * A ZIP code of Newk's home market (Ridgeland, Mississippi), searched where the profile's own finds
 * no rewards location (none in Nevada): any listed location will do.
 */
const FALLBACK_ZIP = "39157";

/** Its favorite-location search box, answered by pickLocation, not typed into again. */
const QUESTIONS: SiteQuestion[] = [{ id: "favoriteLocation", ask: [/\bfavelocation\b/], controls: ["text"], answer: () => leave() }];

/**
 * Its required favorite location: a ZIP code typed in its search box lists the rewards locations
 * near it, and the first one's heart button picks it. The profile's ZIP first, then FALLBACK_ZIP.
 */
async function pickLocation(ctx: AdapterContext): Promise<void> {
  const { cdp } = ctx;
  for (const zip of [ctx.profile.zip.slice(0, 5), FALLBACK_ZIP]) {
    await cdp.evaluate(`(el => { el.value = ""; el.dispatchEvent(new Event("input", { bubbles: true })); })(document.querySelector(${JSON.stringify(BOX)}))`);
    await cdp.fill(BOX, zip, { keyByKey: true, blur: false });
    const listed = await cdp.waitUntil(`!!document.querySelector(${JSON.stringify(PICK)})`, 15_000, "the locations near the ZIP code").then(() => true, () => false);
    if (!listed) continue;
    await cdp.click(PICK);
    if (await cdp.evaluate<boolean>(`document.querySelector(${JSON.stringify(PICK)})?.getAttribute("aria-pressed") === "true"`)) {
      ctx.log(zip === FALLBACK_ZIP ? "Favorite location: none near your ZIP code, so the first listed elsewhere" : "Favorite location: the first listed near your ZIP code");
      return;
    }
  }
  ctx.log("Couldn't pick a favorite location");
}

/**
 * Newk's Eatery rewards, its own site: one sign-up form (name, phone, birth date, a favorite
 * location found by ZIP code, see pickLocation, email, password twice, its terms box, ticked);
 * "Continue" creates the account. Its email and text offers boxes are left unticked. A browser
 * signed in is sent on to its account page. Its password takes 8 to 20 characters ("Your password must include: 8–20 characters").
 */
export default {
  kind: "signup",
  id: "newks-signup",
  name: "Newk's Eatery",
  startUrl: "https://newks.com/account/signup/",
  allowedDomains: ["newks.com"],
  category: "dining",
  async fill(ctx) {
    await ctx.cdp.waitFor('input[name="confirm-password"]', 30_000);
    await pickLocation(ctx);
    const run = withPasswordRule(ctx, /^.{8,20}$/, "Newk's takes only passwords of 8 to 20 characters");
    return fillSteps(run, { next: /(?!)/, submit: /^continue$/i, signUp: true, questions: QUESTIONS, signedInAt: /^https:\/\/newks\.com\/account\/?$/, maxSteps: 2 });
  },
} satisfies SignupAdapter;
