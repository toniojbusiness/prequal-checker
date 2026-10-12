import { QUESTIONS, type FieldInfo } from "../adapters/questions";
import { clickButton, fillSteps, needsFilling, scanPage } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";
import { declineCookies } from "../adapters/kit/cookieBanner";

/** What the email step led to: the site's checks run when its CONTINUE is clicked. */
const AFTER_EMAIL = `(() => {
  const text = document.body?.innerText ?? "";
  if (document.querySelector("#accountSetupFirstName")) return "setup";
  if (/already been registered with another account/i.test(text)) return "taken";
  if (/sailed with us before, but you don.t have a Carnival\\.com account/i.test(text)) return "past-cruiser";
  return "";
})()`;

/**
 * Carnival's "CREATE AN ACCOUNT" page asks for the email first. Its CONTINUE checks the email
 * and opens "ACCOUNT SETUP" (name, birthday, gender, country and state, phone, password). That
 * form's button also reads CONTINUE, and it is the one that creates the account (the site's
 * code posts the profile on it), so the two steps are run separately: a single `next` matching
 * CONTINUE would click the create button. Ticking "agree to enroll in the Carnival Rewards
 * Loyalty Program and accept the ... Terms and Conditions" is the account's terms acceptance
 * (it is sent as termsAndConditionsAccepted); without it the site asks the user to confirm
 * opting out of the free program first. Choosing the United States ticks the marketing emails
 * box by itself, and the run unticks it again. After the create button, the site emails a link
 * that completes the account. Once it is sent, Gmail opens the emailed link in the panel (see
 * SignupAdapter.emailed).
 */
export default {
  kind: "signup",
  id: "carnival-signup",
  name: "Carnival Cruise Line",
  startUrl: "https://www.carnival.com/profile/signup-signin/sign-up",
  allowedDomains: ["carnival.com"],
  emailed: { from: ["carnival.com"], link: "carnival.com" },
  async fill(ctx) {
    const { cdp } = ctx;
    // The cookie banner is a modal: the account setup form behind it can't be filled.
    await declineCookies(cdp);
    await cdp.waitFor("#signUpEmailAddress", 30_000);
    await cdp.fill("#signUpEmailAddress", ctx.profile.email);
    await clickButton(cdp, /^continue$/i);
    let after = "";
    for (const deadline = Date.now() + 20_000; !after && Date.now() < deadline; ) {
      await cdp.sleep(300);
      after = await cdp.evaluate<string>(AFTER_EMAIL);
    }
    if (after === "taken") {
      ctx.log("Carnival already has an account for this email, so there is nothing to create");
      return "existing-account";
    }
    if (after === "past-cruiser") {
      await ctx.handOff("Carnival knows this email from an earlier cruise and sets up its account from a link it emails you. Click \"SEND VERIFICATION EMAIL\" and follow the link, then click Continue.");
    } else if (!after) {
      await ctx.handOff("Carnival didn't open its account setup form. Fix anything it highlighted on the email step, then click Continue.");
    }
    await cdp.waitFor("#accountSetupFirstName", 15_000);
    // The form's boxes carry no labels the filler can read: the password box is known only by its
    // id, and the filler doesn't take the Rewards wording for a terms agreement. Gender is
    // required, though not marked so.
    const missing: string[] = [];
    if (ctx.profile.accountPassword) await cdp.fill("#accountSetupPassword", ctx.profile.accountPassword);
    else missing.push("Password");
    const rewards = (await scanPage(cdp)).fields.find((f) => f.name === "checkboxRewardsLoyaltyProgram");
    if (rewards && !rewards.checked) await cdp.click(`[data-pq-id="${rewards.clickId}"]`);
    await cdp.sleep(300);
    const ticked = !!rewards && (await cdp.evaluate<boolean>(`document.querySelector('[data-pq-id="${rewards.pqId}"]')?.checked === true`));
    ctx.log(ticked ? "Ticked the Carnival Rewards terms" : "Couldn't tick the Carnival Rewards terms");
    if (!ticked) missing.push("the Carnival Rewards terms box");
    // Its gender list (#accountSetupGender), unlabelled for the filler: the profile's gender, as the
    // global question picks it, where it has one.
    if (!(await cdp.evaluate<string>(`document.querySelector("#accountSetupGender")?.value ?? ""`))) {
      const answer = QUESTIONS.find((q) => q.id === "gender")!.answer(ctx.profile, { control: "select", label: "Gender" } as FieldInfo);
      const options = await cdp.evaluate<Array<{ value: string; text: string }>>(`[...(document.querySelector("select#accountSetupGender")?.options ?? [])].map(o => ({ value: o.value, text: o.text.trim() }))`);
      const option = answer?.kind === "choice" ? options.find((o) => o.value && answer.option.test(o.text)) : undefined;
      if (option) await cdp.select("select#accountSetupGender", option.value);
      if (!(await cdp.evaluate<string>(`document.querySelector("#accountSetupGender")?.value ?? ""`))) missing.push("Gender");
    }
    if (missing.length) await ctx.handOff(`${needsFilling(missing)} Then click Continue.`);
    // One page, so there is never a button to advance with: its CONTINUE creates the account.
    return fillSteps(ctx, { next: /(?!)/, submit: /^continue$/i, signUp: true, maxSteps: 2 });
  },
} satisfies SignupAdapter;
