import { clickLink } from "../../adapters/kit/links";
import { clickButtonIfShown } from "../../adapters/kit/popups";
import { text, type SiteQuestion } from "../../adapters/questions";
import { clickButton, fillSteps, type FillOutcome, type StepRules } from "../../adapters/stepFiller";
import type { Category } from "../../../shared/categories";
import type { AdapterContext, SignupAdapter } from "../../adapters/types";

/**
 * The form's "Display Name" takes 15 characters or fewer, no email address or link: the profile's
 * first name, cut to 15.
 */
const QUESTIONS: SiteQuestion[] = [
  { id: "displayName", ask: [/^display name\b/], controls: ["text"], answer: (p) => text(p.firstName.slice(0, 15)) },
];

/** Both sign-in pages' email steps: their "Continue" ("Join now" on some) joins, so nothing advances. */
const RULES = {
  next: /(?!)/,
  submit: /^(sign up|create (an |my )?account|join( now)?|continue)$/i,
  signUp: true,
  maxSteps: 4,
  // The older page's answer to an email its realm already has.
  existingAccount: /\binvalid email address\b/i,
  // Its code page ("Check your email"), whose five boxes take the code it emails.
  blockers: [{ text: /\benter your unique code below\b/i, what: "the code it emailed you", emailed: true }],
} satisfies StepRules;

/**
 * The code page can draw its boxes a moment after the email step is judged sent (People's): one
 * still showing ("Enter your unique code below") is filled as a step of its own, its code read
 * from Gmail.
 */
async function codeStep(ctx: AdapterContext, outcome: FillOutcome): Promise<FillOutcome> {
  if (outcome !== "submitted") return outcome;
  const showing = `/enter your unique code below/i.test(document.body?.innerText ?? "")`;
  if (!(await ctx.cdp.evaluate<boolean>(showing))) return outcome;
  ctx.log("Its code page is still showing; reading the code it emailed");
  return fillSteps(ctx, { ...RULES, existingAccount: undefined, maxSteps: 2 });
}

/**
 * A People Inc. (formerly Dotdash Meredith) brand's free account, each brand its own Keycloak
 * realm on its own sign-in host (auth.<brand>.com), so one account per brand: the brand's
 * /authentication/login sends the browser to its sign-in page. On the older one ("Sign in to
 * <brand>") "Join now" opens "Create an account", whose "Sign up with Email" asks the email and a
 * display name, sent with "Join now"; on the newer one ("Continue to <brand>") "Continue with
 * Email" asks the email alone, its "Continue" or "Join now" signing in or joining. Either way the
 * site then emails a code, typed in from Gmail and sent with "Log me in", which signs the new
 * account in. An older page that already has the email, from a join whose code never went in, is
 * finished from its "Log in with Email" step the same way. Signing up agrees to the terms and, as
 * the page says, opts into People Inc. brands' emails (no box to untick).
 */
export function peopleIncSignup(id: string, name: string, domain: string, category: Category = "entertainment"): SignupAdapter {
  const startUrl = `https://www.${domain}/authentication/login?relativeRedirectUrl=%2F`;
  return {
    kind: "signup",
    id,
    name,
    startUrl,
    allowedDomains: [domain],
    category,
    // Its code, from the brand's own domain (Food & Wine's came from foodandwine.com).
    emailed: { from: [domain], confirm: /^(log me in|verify( code| email)?|submit|confirm|log in|sign in)$/i },
    async fill(ctx) {
      // A brand on the newer sign-in page ("Continue to <brand>") has one email step for signing in
      // and joining; the others link to their "Create an account" page.
      const newer = await clickButtonIfShown(ctx.cdp, /^continue with email$/i, 30_000);
      if (!newer) {
        await clickLink(ctx.cdp, /^join now$/i, 15_000);
        await clickButton(ctx.cdp, /^sign up with email$/i, 30_000);
      }
      const outcome = await fillSteps(ctx, { ...RULES, questions: QUESTIONS });
      if (newer || outcome !== "existing-account") return codeStep(ctx, outcome);
      // The realm has the email from a join whose emailed code never went in: its "Log in with
      // Email" step sends a new code, which finishes it.
      ctx.log("The site already has this email from an unfinished join; finishing it from Log in with Email");
      await ctx.cdp.goto(startUrl);
      await clickButton(ctx.cdp, /^log in with email$/i, 45_000);
      return codeStep(ctx, await fillSteps(ctx, { ...RULES, existingAccount: undefined }));
    },
  };
}
