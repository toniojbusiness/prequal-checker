import { choice, leave, type SiteQuestion } from "../adapters/questions";
import { magentoSignup } from "./families/magento";

/** Its trade question (picked Yes by the site) is answered No; the street's second line is left empty. */
const QUESTIONS: SiteQuestion[] = [
  { id: "trade", ask: [/\bcustom_trade\b/, /\btrade\b/], controls: ["radio"], answer: () => choice(/^no\b/i) },
  { id: "addressLine2", ask: [/^street address 2\b/], controls: ["text"], answer: () => leave() },
];

/**
 * Nemo Tile + Stone (tile and stone), on Magento (no reCAPTCHA in its page): its form adds a phone and
 * the address, a trade question and "I have read and accept the Privacy Policy", ticked by its own
 * element; its create button reads "Submit".
 */
export default {
  ...magentoSignup("nemotile-signup", "Nemo Tile + Stone", "https://nemotile.com/customer/account/create/", { questions: QUESTIONS, terms: 'input[name^="amccpa_agreement"]', submit: /^submit$/i }),
  category: "retail-home",
};
