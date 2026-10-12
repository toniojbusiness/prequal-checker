import { choice, leave, text, type SiteQuestion } from "../adapters/questions";
import { sfccSignup } from "./families/sfcc";

/**
 * Its gender, country and consent fields carry no label of their own, only their names, so the
 * global questions don't read them; its birth date is typed DD-MM-YYYY; its optional phones, each
 * with a dialling-code list, are left empty.
 */
const QUESTIONS: SiteQuestion[] = [
  {
    id: "gender",
    ask: [/customer_gender\b/],
    controls: ["select"],
    answer: (p) => (p.gender === "male" ? choice(/^men\W?s$/i) : p.gender === "female" ? choice(/^women\W?s$/i) : null),
  },
  { id: "country", ask: [/customer_country\b/], controls: ["select"], answer: () => choice(/^united states( of america)?$/i) },
  {
    id: "dateOfBirth",
    ask: [/customer_birthday\b/],
    controls: ["text"],
    answer: (p) => text(`${p.dateOfBirth.slice(8, 10)}-${p.dateOfBirth.slice(5, 7)}-${p.dateOfBirth.slice(0, 4)}`),
  },
  { id: "phone", ask: [/customer_(prefix)?(mobile|phone)\b/i], controls: ["text", "select"], answer: () => leave() },
  // Consent to commercial emails and to profiling: no, as a sign-up never opts in to marketing.
  { id: "marketingConsent", ask: [/customer_privacy(marketing|profiling)\b/], controls: ["radio"], answer: () => choice(/\bdon\W?t give my consent\b/i) },
];

/**
 * Its two consent radio groups' "I don't give my consent", chosen in the page itself: a click on the
 * first group's button doesn't take (test run: the filler's click left it unchosen).
 */
const DECLINE_CONSENTS = `(() => {
  const no = [...document.querySelectorAll('input[type="radio"][name$="_privacyMarketing"], input[type="radio"][name$="_privacyProfiling"]')]
    .filter((el) => /\\bdon\\W?t give my consent\\b/i.test([...(el.labels ?? [])].map((l) => l.innerText).join(" ")));
  for (const el of no) if (!el.checked) el.click();
  return no.length;
})()`;

/** Diadora, on Salesforce Commerce Cloud: its form also requires a gender (Men's or Women's), a date of birth, a country and two consent choices, both answered no. */
export default { ...sfccSignup("diadora-signup", "Diadora", "https://www.diadora.com/register", {
  prepare: async (ctx) => {
    // The radios themselves are drawn hidden, under the site's own buttons.
    await ctx.cdp.waitUntil(`!!document.querySelector('input[name$="_privacyProfiling"]')`, 30_000, "the consent choices");
    ctx.log(`Consents declined in the page: ${await ctx.cdp.evaluate<number>(DECLINE_CONSENTS)} of 2`);
  },
  questions: QUESTIONS,
}), category: "retail-sports" };
