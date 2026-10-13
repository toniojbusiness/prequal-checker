import { leave, type SiteQuestion } from "../adapters/questions";
import { magentoSignup } from "./families/magento";

/** Its optional "Enroll in SMS Marketing Messages" number and texts box are left empty. */
const QUESTIONS: SiteQuestion[] = [
  { id: "smsNumber", ask: [/\baccountphonenumber\b/, /\bsms marketing\b/], controls: ["text"], answer: () => leave() },
  { id: "smsConsent", ask: [/\baccountsmsconsent\b/, /\bpromotional text/], controls: ["checkbox"], answer: () => leave() },
];

/**
 * Big Dee's Tack & Vet Supplies (equestrian), on Magento: its "I agree to the Privacy Policy" box,
 * mostly a link, is ticked by its own element; the newsletter box the site ticks is unticked.
 */
export default {
  ...magentoSignup("bigdweb-signup", "Big Dee's Tack & Vet Supplies", "https://www.bigdweb.com/customer/account/create/", { questions: QUESTIONS, terms: 'input[name^="is_consented"]' }),
  category: "pets",
};
