import { fillSteps } from "../adapters/stepFiller";
import type { AdapterContext, SignupAdapter } from "../adapters/types";
import { clickLink } from "../adapters/kit/links";

const PASSWORD = 'input[type="password"]';
const CREATE_LINK = /^create account$/i;
/** The create-account form, which loads a few seconds after its page does, behind a spinner. */
const FORM_SHOWN = `document.title === "Registration" && !!document.querySelector(${JSON.stringify(PASSWORD)})`;

/**
 * Opens the create-account form from the sign-in page's "Create account" link, a route of the
 * sign-in app (#/service/StaplesRegistration). A click while that app is still starting up can go
 * unanswered, the sign-in page staying as it was (once in a sweep of 18 sites): the link is then
 * clicked again, rather than the form waited for longer.
 */
async function openCreateForm(ctx: AdapterContext): Promise<void> {
  const { cdp } = ctx;
  const deadline = Date.now() + 45_000;
  await clickLink(cdp, CREATE_LINK, 30_000);
  let clicked = Date.now();
  while (!(await cdp.evaluate<boolean>(FORM_SHOWN))) {
    if (Date.now() > deadline) throw new Error("Timed out waiting for Staples' create-account form");
    if (Date.now() - clicked > 8000) {
      try {
        await clickLink(cdp, CREATE_LINK, 1000);
        ctx.log("The create-account link didn't open the form, clicking it again");
      } catch {
        // The link is gone: the form is on its way.
      }
      clicked = Date.now();
    }
    await cdp.sleep(500);
  }
}

/**
 * Types the saved password before anything else. Once the rest of the form is filled, leaving
 * the password box sends the form to be checked against the password rules, and the page then
 * redraws the form with an empty password box (the other boxes keep what was typed): typed
 * first, the password stays. Retyped if the form redrew anyway.
 */
async function typePasswordFirst(ctx: AdapterContext): Promise<void> {
  const { cdp } = ctx;
  const holds = `(el => !!el && el.value === ${JSON.stringify(ctx.profile.accountPassword)})(document.querySelector(${JSON.stringify(PASSWORD)}))`;
  for (let attempt = 0; attempt < 3; attempt++) {
    await cdp.waitFor(PASSWORD, 10_000);
    await cdp.fill(PASSWORD, ctx.profile.accountPassword, { keyByKey: true });
    await cdp.sleep(3000);
    if (await cdp.evaluate<boolean>(holds)) return;
  }
}

/**
 * Staples signs in through identity.staples.com (Ping's ForgeRock), whose sign-in page links
 * "First time with us? Create account" to the whole create-account form on one page: email,
 * first and last name, phone and a password, ending in "Create Account", which stays greyed out
 * until the form is complete. Creating the account agrees to the terms by the click itself
 * ("By creating an account, you agree to Staples Terms and Conditions and Staples Easy
 * Rewards"); there is no box to tick. The page also states "By creating an account, you agree
 * to ... You also agree to receive Staples promotional communications", with no box to decline
 * them. This is accepted: such accounts are created anyway, and this note records it. The run
 * unticks only optional marketing boxes, so this is unchanged.
 */
export default {
  kind: "signup",
  id: "staples-signup",
  name: "Staples",
  // Redirects to the sign-in page on identity.staples.com, which has no create-account address of its own.
  startUrl: "https://www.staples.com/idm/com/login",
  allowedDomains: ["staples.com"],
  async fill(ctx) {
    await openCreateForm(ctx);
    await typePasswordFirst(ctx);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, maxSteps: 2 });
  },
} satisfies SignupAdapter;
