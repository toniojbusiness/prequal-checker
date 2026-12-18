import { clickLink } from "../adapters/kit/links";
import { clickButtonIfShown } from "../adapters/kit/popups";
import { leave, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** The header's account button: "My Account Sign-in" on most loads, "My Account" on others. */
const OPENER = /^my account( sign-?in)?$/i;

/** Whether the sign-in panel is open: its "Continue with Google" button shows only in it. */
const PANEL_OPEN = `[...document.querySelectorAll("button")].some(b => b.getClientRects().length > 0 && /^continue with google$/i.test((b.innerText || "").trim()))`;

/**
 * The home page's own "Join Edmunds" newsletter box ("Email Address", beside "Sign Up"), which
 * joins its mailing list: never filled, and its "Sign Up" is never a button of this sign-up.
 */
const QUESTIONS: SiteQuestion[] = [{ id: "newsletterEmail", ask: [/^email address\b/], controls: ["text"], answer: () => leave() }];

/**
 * Edmunds (car research), on its own site. The header's account button (see OPENER) opens its
 * sign-in panel, which takes the email first ("Email *", then "Continue", agreeing to its Visitor
 * Agreement); a new email gets a password box (passwordSignUp) and "Submit", which creates the
 * free account. An email that has an account gets its sign-in password box instead, where the run
 * stops with the account there. The panel can take a while to open, and a click before the page's
 * scripts have started opens nothing: the run then filled the home page's newsletter box instead
 * and took its "Sign Up" for the create button, so it now waits for the panel itself, clicking
 * again while it stays shut, and only the panel's own "Continue" and "Submit" count.
 */
export default {
  kind: "signup",
  id: "edmunds-signup",
  name: "Edmunds",
  startUrl: "https://www.edmunds.com/",
  allowedDomains: ["edmunds.com"],
  category: "services",
  async fill(ctx) {
    const { cdp } = ctx;
    const timedOutOnly = (err: unknown) => {
      if (!(err instanceof Error && err.message.startsWith("Timed out"))) throw err;
    };
    for (let attempt = 0; attempt < 4 && !(await cdp.evaluate<boolean>(PANEL_OPEN)); attempt++) {
      if (!(await clickButtonIfShown(cdp, OPENER, attempt ? 5000 : 30_000))) await clickLink(cdp, OPENER);
      await cdp.waitUntil(PANEL_OPEN, 6000, "Edmunds' sign-in panel").catch(timedOutOnly);
      // Where the header's button opens a menu instead, its "Sign in" opens the panel.
      if (!(await cdp.evaluate<boolean>(PANEL_OPEN)) && (await clickButtonIfShown(cdp, /^sign[- ]?in$/i, 2000))) {
        await cdp.waitUntil(PANEL_OPEN, 6000, "Edmunds' sign-in panel").catch(timedOutOnly);
      }
    }
    await cdp.waitUntil(PANEL_OPEN, 5000, "Edmunds' sign-in panel");
    return fillSteps(ctx, {
      next: /^continue$/i,
      submit: /^submit$/i,
      signUp: true,
      questions: QUESTIONS,
      existingAccountAt: 'input[type="password"]:not([name="passwordSignUp"])',
      maxSteps: 4,
    });
  },
} satisfies SignupAdapter;
