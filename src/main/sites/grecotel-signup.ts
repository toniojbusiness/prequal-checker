import { withPasswordRule } from "../adapters/kit/password";
import { clickIfShown } from "../adapters/kit/popups";
import { check, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** The form's password rule: a lower-case and a capital letter, a digit and one of !@#$%^&*. */
const PASSWORD_RULE = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[!@#$%^&*]).{8,}$/;

/** The required club terms box ("By subscribing to Grecotel's Loyalty Club you accept the relevant Terms and Conditions") agrees to its terms. */
const QUESTIONS: SiteQuestion[] = [{ id: "termsAgreement", ask: [/\bby subscribing to grecotel.{1,3}s loyalty club\b/], controls: ["checkbox"], answer: () => check() }];

/**
 * Grecotel (hotels and resorts in Greece) and its free Privilege Club, on its own WordPress site:
 * the header's "PRIVILEGE CLUB" slides in a dialog on its log-in form, and its "JOIN NOW" swaps
 * in the join form (both drawn off screen until then): the email, first and last name and the
 * password twice, with the club's terms box, ticked (by script: a styled stand-in covers it); its
 * "JOIN NOW" creates the membership. The log-in form is never filled. Cookiebot's banner is
 * answered "Reject non-essential".
 */
export default {
  kind: "signup",
  id: "grecotel-signup",
  name: "Grecotel",
  startUrl: "https://www.grecotel.com/",
  allowedDomains: ["grecotel.com"],
  category: "travel",
  async fill(ctx) {
    const form = "form#registrationForm";
    // Cookiebot's banner covers the page; "Reject non-essential".
    await clickIfShown(ctx.cdp, "#CybotCookiebotDialogBodyButtonDecline", 10_000);
    await ctx.cdp.waitUntil(`document.querySelector("${form}")`, 30_000, "the join form");
    // The header's "PRIVILEGE CLUB" opens the dialog on its log-in form.
    await ctx.cdp.evaluate(`([...document.querySelectorAll("a, button")].find((e) => /privilege club/i.test(e.textContent) && e.getClientRects().length)?.click(), true)`);
    await ctx.cdp.sleep(1500);
    // Its "JOIN NOW" is a span whose click handler swaps in the join form.
    await ctx.cdp.evaluate(`([...document.querySelectorAll("span.register")].find((s) => /^join now$/i.test(s.textContent.trim()) && s.getClientRects().length)?.click(), true)`);
    await ctx.cdp.waitFor(`${form} #confirm_password`, 15_000);
    // The terms box sits under its styled stand-in, where no click reaches it, so it is ticked by script.
    await ctx.cdp.evaluate(`(() => { const box = document.querySelector("${form} #registerTerms"); if (box && !box.checked) box.click(); return true; })()`);
    const run = withPasswordRule(ctx, PASSWORD_RULE, "Grecotel takes only passwords of 8 or more characters with a lower-case and a capital letter, a digit and one of !@#$%^&*");
    // One page, so there is never a button to advance with.
    return fillSteps(run, {
      next: /(?!)/,
      submit: /^join now$/i,
      signUp: true,
      form,
      maxSteps: 2,
      questions: QUESTIONS,
      // The dialog scrolls inside itself, and its "JOIN NOW" starts below its fold.
      beforePage: async ({ cdp }) => {
        await cdp.evaluate(`(() => {
          const buttons = [...document.querySelectorAll("${form} button.remote__register")];
          // A copy for the other layout, never shown, is set aside so only the shown one is clicked.
          for (const b of buttons) if (!b.getClientRects().length) b.removeAttribute("type"), b.setAttribute("hidden", "");
          buttons.find((b) => b.getClientRects().length)?.scrollIntoView({ block: "center" });
          return true;
        })()`);
      },
    });
  },
} satisfies SignupAdapter;
