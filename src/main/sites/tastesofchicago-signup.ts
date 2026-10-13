import { choice, leave, QUESTIONS as GLOBAL_QUESTIONS, type SiteQuestion } from "../adapters/questions";
import { bigcommerceSignup } from "./families/bigcommerce";

/**
 * Its optional gift message and date fields are left empty, and its country (11) and state (12)
 * lists, unlabelled, are read by their BigCommerce names.
 */
const QUESTIONS: SiteQuestion[] = [
  { id: "country", ask: [/\bformfield\[2\]\[11\]/], controls: ["select"], answer: () => choice(/^united states$/i) },
  { ...GLOBAL_QUESTIONS.find((q) => q.id === "state")!, ask: [/\bformfield\[2\]\[12\]/] },
  { id: "giftMessage", ask: [/\bgift message\b/], controls: ["text"], answer: () => leave() },
  { id: "optionalDate", ask: [/\bdate\b/], controls: ["text", "select"], answer: () => leave() },
];

/** Tastes of Chicago (Chicago foods shipped nationwide), on BigCommerce: its form also requires a phone. */
export default {
  ...bigcommerceSignup("tastesofchicago-signup", "Tastes of Chicago", "tastesofchicago.com", "https://www.tastesofchicago.com/login.php?action=create_account", QUESTIONS),
  category: "retail-food",
};
