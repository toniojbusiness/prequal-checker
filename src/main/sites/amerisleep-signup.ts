import { choice, leave, QUESTIONS as GLOBAL_QUESTIONS, type SiteQuestion } from "../adapters/questions";
import { bigcommerceSignup } from "./families/bigcommerce";

/**
 * Its form's boxes carry no labels, only BigCommerce's FormField[2][n] names: its country (11) and
 * state (12) lists are read by name, and its optional company (6) left empty.
 */
const QUESTIONS: SiteQuestion[] = [
  { id: "country", ask: [/\bformfield\[2\]\[11\]/], controls: ["select"], answer: () => choice(/^united states$/i) },
  { ...GLOBAL_QUESTIONS.find((q) => q.id === "state")!, ask: [/\bformfield\[2\]\[12\]/] },
  { id: "company", ask: [/\bformfield\[2\]\[6\]/], controls: ["text"], answer: () => leave() },
];

/** Amerisleep (mattresses), on BigCommerce. */
export default { ...bigcommerceSignup("amerisleep-signup", "Amerisleep", "amerisleep.com", "https://amerisleep.com/login.php?action=create_account", QUESTIONS), category: "retail-home" };
