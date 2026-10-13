import { choice, type SiteQuestion } from "../adapters/questions";
import { bigcommerceSignup } from "./families/bigcommerce";

/** Its required newsletter yes/no radio, answered no. */
const QUESTIONS: SiteQuestion[] = [{ id: "newsletter", ask: [/\bup-to-date\b|\bnewsletter\b|\bkeep me\b/], controls: ["radio"], answer: () => choice(/^no\b/i) }];

/** Garrett Popcorn Shops (popcorn and chocolate gifts), on BigCommerce. */
export default { ...bigcommerceSignup("garrettpopcorn-signup", "Garrett Popcorn Shops", "garrettpopcorn.com", "https://www.garrettpopcorn.com/login.php?action=create_account", QUESTIONS), category: "retail-food" };
