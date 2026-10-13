import { choice, type SiteQuestion } from "../adapters/questions";
import { bigcommerceSignup } from "./families/bigcommerce";

/** Its residence-or-business radios, a residence. */
const QUESTIONS: SiteQuestion[] = [{ id: "addressType", ask: [/\bresidence\b|\bbusiness\b/], controls: ["radio"], answer: () => choice(/^residen/i) }];

/** Tumbl Trak (gymnastics and cheer equipment), on BigCommerce. */
export default { ...bigcommerceSignup("tumbltrak-signup", "Tumbl Trak", "tumbltrak.com", "https://www.tumbltrak.com/login.php?action=create_account", QUESTIONS), category: "retail-sports" };
