import { leave, type SiteQuestion } from "../adapters/questions";
import { bigcommerceSignup } from "./families/bigcommerce";

/** Its optional "additional information" box is left empty. */
const QUESTIONS: SiteQuestion[] = [{ id: "additionalInfo", ask: [/\badditional information\b/], controls: ["text"], answer: () => leave() }];

/** Beauty Bridge (prestige beauty marketplace), on BigCommerce: its form also requires a phone. */
export default {
  ...bigcommerceSignup("beautybridge-signup", "Beauty Bridge", "beautybridge.com", "https://www.beautybridge.com/login.php?action=create_account", QUESTIONS),
  category: "retail-beauty",
};
