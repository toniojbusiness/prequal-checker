import { fillQuote, HOME_OR_RENTERS } from "../adapters/kit/quote";
import { leave, type SiteQuestion } from "../adapters/questions";
import { waitForBox } from "../adapters/kit/signupSteps";
import type { QuoteAdapter } from "../adapters/types";

/**
 * Its "Address to insure" and "Full Name" boxes open into the address's and the name's own boxes
 * (Street, City, State, Zip Code; First, Middle and Last Name) as they take the focus, which are
 * filled instead: the two are left.
 */
const QUESTIONS: SiteQuestion[] = [
  { id: "addressToInsure", ask: [/^address to insure\b/i], controls: ["text"], answer: () => leave() },
  { id: "fullNameBox", ask: [/^full name\b/i], controls: ["text"], answer: () => leave() },
];

/**
 * State Farm, on its own site: the home page's quote box asks the product (Renters for a profile
 * that rents, Homeowners for one that owns; never auto, as the profile has no vehicle) and the ZIP
 * ("Start a quote"), then its Quote & Buy pages ask the address to insure and the applicant (name,
 * birth date, email, phone), whose consumer report disclosure ("I have read and acknowledged these
 * disclosures") goes to the user, and so on until the price, where the run stops. Never a purchase
 * or bind.
 */
export default {
  kind: "quote",
  id: "statefarm-quote",
  name: "State Farm Home or Renters",
  startUrl: "https://www.statefarm.com/",
  // Its quote pages load State Farm's own scripts from st8fm.com and AWS WAF's check from
  // awswaf.com; without them the quote opens on an error page.
  allowedDomains: ["statefarm.com", "st8fm.com", "awswaf.com"],
  category: "services",
  async fill(ctx) {
    await waitForBox(ctx, /zip/i);
    // The home page has other ZIP boxes (find an agent, discounts); only the quote box's form is filled there.
    return fillQuote(ctx, { questions: [...QUESTIONS, HOME_OR_RENTERS], form: 'form:has(select[name="productName"])' });
  },
} satisfies QuoteAdapter;
