import { declineCookies } from "../adapters/kit/cookieBanner";
import { fillQuote } from "../adapters/kit/quote";
import { check, QUESTIONS as GLOBAL_QUESTIONS, uncheck, type SiteQuestion } from "../adapters/questions";
import type { QuoteAdapter } from "../adapters/types";

/**
 * Its products are boxes of their own (`productcheckbox`): only the profile's one is ticked, never
 * auto. "Policy address" (`policyAddress.fullAddress`) is the street, picked from its suggestions.
 */
const QUESTIONS: SiteQuestion[] = [
  { ...GLOBAL_QUESTIONS.find((q) => q.id === "addressLine1")!, ask: [/\bpolicyaddress\.fulladdress\b/i] },
  {
    id: "insuranceProduct",
    ask: [/\bproductcheckbox\b/i],
    controls: ["checkbox"],
    answer: (p, f) => (/^renters\b/i.test(f.label) ? (p.housingStatus === "own" ? uncheck() : check()) : /^home\b/i.test(f.label) ? (p.housingStatus === "own" ? check() : uncheck()) : uncheck()),
  },
];

/**
 * Its buttons are Bolt web components (`<bolt-button> Continue </bolt-button>`) whose words sit
 * outside their shadow button, which reads as empty: each is named by its own `arialabel`, which
 * Bolt gives the button as its aria-label, so the run can find it. Its pages draw their buttons
 * again as they are filled, so the page is watched for new ones.
 */
const NAME_BUTTONS = `(() => {
  const name = () => document.querySelectorAll("bolt-button:not([arialabel])").forEach((host) => {
    const words = host.textContent.trim().replace(/\\s+/g, " ");
    if (words && words.length <= 40) host.setAttribute("arialabel", words);
  });
  name();
  if (!window.__pqNamesButtons) {
    window.__pqNamesButtons = true;
    new MutationObserver(name).observe(document.body, { childList: true, subtree: true, characterData: true });
  }
})()`;

/**
 * Nationwide, on its quote site (Nationwide Connect): "Build your own bundle" asks the products
 * (Renters for a profile that rents, Home for one that owns; never auto, as the profile has no
 * vehicle; "Start your quote"), then "The basics" the address, name, birth date, gender and marital
 * status beside its Credit Notice, then a page at a time (the profile's Home fields) until the
 * price, where the run stops. Never a purchase or bind.
 */
export default {
  kind: "quote",
  id: "nationwide-quote",
  name: "Nationwide Home or Renters",
  startUrl: "https://getaquote.nationwide.com/",
  // Its quote site draws its pages from Contentful (cdn.contentful.com).
  allowedDomains: ["nationwide.com", "contentful.com"],
  category: "services",
  async fill(ctx) {
    await ctx.cdp.waitUntil(`!!document.querySelector('input[name="productcheckbox"]')`, 45_000, "the products");
    await declineCookies(ctx.cdp, { reject: /^decline$/i });
    return fillQuote(ctx, {
      questions: QUESTIONS,
      // "The basics" sends the name, birth date and address with its Credit Notice (the insurance
      // score it may order), a disclosure behind a button the test-run guard can't read: a test run
      // stops on its Continue.
      ...(ctx.testRun ? { nextOnlyIfText: /^(?![\s\S]*\bcredit notice\b)/i, submit: /^continue$/i, submitOnlyIfText: /\bcredit notice\b/i } : {}),
      beforePage: async ({ cdp }) => {
        await cdp.evaluate(NAME_BUTTONS);
      },
    });
  },
} satisfies QuoteAdapter;
