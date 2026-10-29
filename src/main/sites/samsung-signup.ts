import { check, choice, text, type SiteQuestion } from "../adapters/questions";
import { clickButton, fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";
import { declineCookies } from "../adapters/kit/cookieBanner";
import { clickLink } from "../adapters/kit/links";
import { clickButtonIfShown } from "../adapters/kit/popups";

const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];

const QUESTIONS: SiteQuestion[] = [
  // The two terms the "Agree" button waits for. Their labels end in "Details", the link beside
  // each; the other boxes say "(optional)" and are left as they are.
  { id: "termsAgreement", ask: [/^samsung service terms and conditions\b/, /^notice of financial incentives\b/], controls: ["checkbox"], answer: () => check() },
  // The date of birth is a month list and two boxes labelled only "Month", "Day" and "Year".
  { id: "birthMonth", ask: [/^month( \||$)/], controls: ["select"], answer: (p) => {
    const name = MONTHS[Number(p.dateOfBirth.slice(5, 7)) - 1]!;
    return choice({ test: (o) => o.trim().toLowerCase() === name });
  } },
  { id: "birthDay", ask: [/^day( \||$)/], controls: ["text"], answer: (p) => text(String(Number(p.dateOfBirth.slice(8, 10)))) },
  { id: "birthYear", ask: [/^year( \||$)/], controls: ["text"], answer: (p) => text(p.dateOfBirth.slice(0, 4)) },
];

/**
 * A Samsung account is one account for every Samsung service, served from account.samsung.com. The
 * US store's "Sign in" opens its email page ("Sign in to get started"), whose "Create account"
 * leads to an age check ("Create account for myself", since October 2026), then the terms page:
 * "Samsung Service Terms and Conditions" and "Notice of Financial Incentives", which "Agree" waits
 * for, and three optional boxes (customization service, news and offers, personalized ads) left as
 * they are. "Agree" leads to "Create your Samsung account": email, password twice, first and last
 * name, date of birth (a month list, day and year boxes) and ZIP code, all required, ending in
 * "Next". "Next" is the create button: it sends the details and opens the email check ("Verify
 * your account"), where the site emails a code, which Gmail types (see SignupAdapter.emailed), and
 * may then ask to verify a phone number by text or call, which goes to the user. A test run stops
 * on "Next", before any code is sent. The two forms carry reCAPTCHA Enterprise's invisible badge,
 * which can turn into a checkbox the user ticks (captchaAtSubmit). Mapped with --explore up to
 * "Create your Samsung account" (reached by its address, without ticking the terms); what follows
 * "Next" is from the site's scripts. The cookie banner is answered "Decline All".
 */
export default {
  kind: "signup",
  id: "samsung-signup",
  name: "Samsung",
  startUrl: "https://www.samsung.com/us/",
  allowedDomains: ["samsung.com"],
  // Its account emails come from samsung-mail.com (the code of a real run's "Verify your account").
  emailed: { from: ["samsung-mail.com"] },
  captchaAtSubmit: true,
  async fill(ctx) {
    const { cdp } = ctx;
    await declineCookies(cdp);
    await clickLink(cdp, /^sign in$/i, 30_000);
    await clickButton(cdp, /^create account$/i, 30_000);
    // Since October 2026 an age check comes first: the account is for the user, not a child.
    await clickButtonIfShown(cdp, /^create account for myself$/i, 15_000);
    return fillSteps(ctx, {
      next: /^agree$/i,
      submit: /^next$/i,
      signUp: true,
      // "Next" also leaves the sign-in email page, never reached again here.
      createPage: /\/iam\/sign-up\/informations\b/,
      questions: QUESTIONS,
      existingAccount: /\bthat email address is already registered\b/i,
      blockers: [
        { text: /\bverify your account\b/i, what: "the code Samsung emailed you", emailed: true },
        { text: /\bverify your phone\b/i, what: "the code it texted you" },
      ],
      maxSteps: 4,
    });
  },
} satisfies SignupAdapter;
