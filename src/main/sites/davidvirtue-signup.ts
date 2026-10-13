import { choice, type SiteQuestion } from "../adapters/questions";
import { bigcommerceSignup } from "./families/bigcommerce";

/** Its required "How did you hear about us?" list is answered "Other". */
const QUESTIONS: SiteQuestion[] = [{ id: "heardFrom", ask: [/\bhow did you hear about us\b/], controls: ["select"], answer: () => choice(/^other$/i) }];

/** David Virtue (hand-crafted jewelry), on BigCommerce: its form also requires a phone. */
export default {
  ...bigcommerceSignup("davidvirtue-signup", "David Virtue", "davidvirtue.com", "https://www.davidvirtue.com/login.php?action=create_account", QUESTIONS),
  category: "retail-jewelry",
};
