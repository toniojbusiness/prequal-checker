import { declineCookies } from "../adapters/kit/cookieBanner";
import { withPasswordRule } from "../adapters/kit/password";
import { QUESTIONS as GLOBAL_QUESTIONS, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * The form's password rule (its own wording and its validators): at least 8 characters, with at
 * least three of a capital letter, a lowercase letter, a number and a special character.
 */
const takesPassword = (password: string) =>
  password.length >= 8 && [/[A-Z]/, /[a-z]/, /\d/, /[^A-Za-z0-9]/].filter((re) => re.test(password)).length >= 3;

const QUESTIONS: SiteQuestion[] = [
  // "I confirm I am of lawful age in my Country of residence, I have read and accept the IHG One
  // Rewards Membership Terms and conditions and I consent to receive marketing messages from IHG
  // and IHG's third party partners.": required, so it is the terms box.
  { ...GLOBAL_QUESTIONS.find((q) => q.id === "termsAgreement")!, ask: [/^i confirm i am of lawful age\b/] },
];

/**
 * Page-side: IHG's page splits its form in two sibling <form>s, the names, email, country and
 * password in one, the two consent boxes and "Join for free" in the other. The run reads only the
 * form its create button is in, so the first form's controls are given to the second (their
 * form attribute), now and as the site adds more (the ZIP box a US address gets). Nothing
 * changes for the page: Angular reads the controls by their bindings, and sends neither form.
 */
const ONE_FORM = `(() => {
  const join = document.querySelector('button[data-testid="joinNowButton"]')?.form;
  const details = document.getElementById("firstName")?.form;
  if (!join || !details || join === details) return;
  const done = (window.__pqOneForm ||= new WeakSet());
  if (done.has(details)) return;
  done.add(details);
  join.id ||= "pq-ihg-join";
  const adopt = () => {
    for (const el of details.querySelectorAll("input, select, textarea")) if (el.getAttribute("form") !== join.id) el.setAttribute("form", join.id);
  };
  adopt();
  new MutationObserver(adopt).observe(details, { childList: true, subtree: true });
})()`;

/**
 * IHG One Rewards' "Join IHG One Rewards for free" page is one form: first and last name, email,
 * country/region (a US address then adds a ZIP box), a password, and two required boxes: the
 * lawful-age and terms box (see QUESTIONS), which also consents to marketing messages from IHG
 * and its partners, so joining signs up for them with no way to opt out on the form (the member
 * profile manages them later), and the privacy consent. A required box that also signs up for
 * marketing stays ticked: the run unticks only optional marketing boxes. "Join for free" stays
 * greyed out until both are ticked, then creates the account through SAP Customer Data Cloud
 * (Gigya), which may ask for a CAPTCHA when it scores the request as risky; that goes to the
 * user. The TrustArc cookie banner is answered with "OPT-OUT". No bot check was seen on 4 loads.
 * The two forms are read as one (see ONE_FORM).
 */
export default {
  kind: "signup",
  id: "ihg-signup",
  name: "IHG One Rewards",
  startUrl: "https://www.ihg.com/rewardsclub/us/en/enrollment/join",
  allowedDomains: ["ihg.com"],
  async fill(ctx) {
    const { cdp } = ctx;
    await declineCookies(cdp, { reject: /^opt-out$/i });
    await cdp.waitFor('button[data-testid="joinNowButton"]', 20_000);
    await cdp.evaluate<void>(ONE_FORM);
    const run = withPasswordRule(ctx, takesPassword, "IHG takes only passwords of at least 8 characters with three of a capital letter, a lowercase letter, a number and a special character");
    // One page: "Join for free" creates the account.
    return fillSteps(run, {
      next: /(?!)/,
      submit: /^join for free$/i,
      signUp: true,
      questions: QUESTIONS,
      maxSteps: 2,
      // The site can draw the form again; the snippet is a no-op on forms it already joined.
      beforePage: ({ cdp }) => cdp.evaluate<void>(ONE_FORM),
    });
  },
} satisfies SignupAdapter;
