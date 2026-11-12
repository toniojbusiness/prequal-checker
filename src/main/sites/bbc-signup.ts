import { waitForBox } from "../adapters/kit/signupSteps";
import { choice, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** Its last step's required "Yes, I want emails" or "No thanks" pair: No thanks, the captain's answer to marketing. */
const QUESTIONS: SiteQuestion[] = [{ id: "marketingChoice", ask: [/\bi want e-?mails\b/i], controls: ["radio"], answer: () => choice(/^no,? thanks$/i) }];

/**
 * BBC, on its own sign-in (account.bbc.com): the email comes first (Continue; its box, labelled
 * "Email", is now named "username"), then a code it emails, which Gmail types, then the password
 * and birthday steps, and last whether to get its emails (No thanks) and Register. A free account, open outside the UK. Its password step holds
 * only the new password box, marked as a saved one, so it is named as the new password. A browser
 * signed in to an account is sent on to the BBC home page instead, so there is nothing to create.
 */
export default {
  kind: "signup",
  id: "bbc-signup",
  name: "BBC",
  startUrl: "https://account.bbc.com/register",
  allowedDomains: ["bbc.com", "bbc.co.uk"],
  category: "entertainment",
  emailed: { from: ["bbc.co.uk", "bbc.com"] },
  async fill(ctx) {
    await ctx.cdp.waitUntil(`location.hostname === "www.bbc.com" || !!document.querySelector('input[type="email"], input[name*="mail" i], input#user-identifier-input, input[name="username"]')`, 30_000, "the form");
    if (await ctx.cdp.evaluate<boolean>(`location.hostname === "www.bbc.com"`)) {
      ctx.log("BBC opened its home page, signed in, so there is an account and nothing to create");
      return "existing-account";
    }
    await waitForBox(ctx, /e-?mail/i);
    return fillSteps(ctx, { next: /^continue$/i, submit: /^(register|create account|sign up|continue)$/i, signUp: true, newPassword: 'input[type="password"]', questions: QUESTIONS, maxSteps: 6 });
  },
} satisfies SignupAdapter;
