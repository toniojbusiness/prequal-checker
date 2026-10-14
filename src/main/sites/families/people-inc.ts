import { clickLink } from "../../adapters/kit/links";
import { text, type SiteQuestion } from "../../adapters/questions";
import { clickButton, fillSteps } from "../../adapters/stepFiller";
import type { Category } from "../../../shared/categories";
import type { SignupAdapter } from "../../adapters/types";

/**
 * The form's "Display Name" takes 15 characters or fewer, no email address or link: the profile's
 * first name, cut to 15.
 */
const QUESTIONS: SiteQuestion[] = [
  { id: "displayName", ask: [/^display name\b/], controls: ["text"], answer: (p) => text(p.firstName.slice(0, 15)) },
];

/**
 * A People Inc. (formerly Dotdash Meredith) brand's free account, each brand its own Keycloak
 * realm on its own sign-in host (auth.<brand>.com), so one account per brand: the brand's
 * /authentication/login sends the browser to "Sign in to <brand>", whose "Join now" opens "Create
 * an account"; "Sign up with Email" opens its form, the email and a display name, sent with "Join
 * now"; the site then emails a code, typed in from Gmail and sent with "Log me in", to finish it.
 * Signing up agrees to the terms and, as the page says, opts into People Inc. brands' emails (no
 * box to untick).
 */
export function peopleIncSignup(id: string, name: string, domain: string, category: Category = "entertainment"): SignupAdapter {
  return {
    kind: "signup",
    id,
    name,
    startUrl: `https://www.${domain}/authentication/login?relativeRedirectUrl=%2F`,
    allowedDomains: [domain],
    category,
    // Its code, from the brand's own domain (Food & Wine's came from foodandwine.com).
    emailed: { from: [domain], confirm: /^(log me in|verify( code| email)?|submit|confirm|log in|sign in)$/i },
    async fill(ctx) {
      await clickLink(ctx.cdp, /^join now$/i, 45_000);
      await clickButton(ctx.cdp, /^sign up with email$/i, 30_000);
      return fillSteps(ctx, {
        next: /^(continue|next)$/i,
        submit: /^(sign up|create (an |my )?account|join( now)?)$/i,
        signUp: true,
        maxSteps: 4,
        questions: QUESTIONS,
      });
    },
  };
}
