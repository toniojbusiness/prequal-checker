import { leave, type SiteQuestion } from "../adapters/questions";
import { bigcommerceSignup } from "./families/bigcommerce";

/** Its optional gift message and date fields are left empty. */
const QUESTIONS: SiteQuestion[] = [
  { id: "giftMessage", ask: [/\bgift message\b/], controls: ["text"], answer: () => leave() },
  { id: "optionalDate", ask: [/\bdate\b/], controls: ["text", "select"], answer: () => leave() },
];

/** Tastes of Chicago (Chicago foods shipped nationwide), on BigCommerce: its form also requires a phone. */
export default {
  ...bigcommerceSignup("tastesofchicago-signup", "Tastes of Chicago", "tastesofchicago.com", "https://www.tastesofchicago.com/login.php?action=create_account", QUESTIONS),
  category: "retail-food",
};
