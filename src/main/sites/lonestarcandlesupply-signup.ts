import { choice, leave, type SiteQuestion } from "../adapters/questions";
import { bigcommerceSignup } from "./families/bigcommerce";

/** Its "Account Type" (Full-Time Business, Part-Time Business, Hobbyist, Other) is Hobbyist; its optional website and texts box are left empty. */
const QUESTIONS: SiteQuestion[] = [
  { id: "accountType", ask: [/\bformfield\[1\]\[39\]/, /^account type\b/], controls: ["radio"], answer: () => choice(/^hobbyist$/i) },
  { id: "website", ask: [/^website\b/, /\bformfield\[1\]\[44\]/], controls: ["text"], answer: () => leave() },
  { id: "smsConsent", ask: [/\bsms\b/, /\btext messages?\b/], controls: ["checkbox"], answer: () => leave() },
];

/** Lone Star Candle Supply (candle and soap making supplies), on BigCommerce. */
export default {
  ...bigcommerceSignup("lonestarcandlesupply-signup", "Lone Star Candle Supply", "lonestarcandlesupply.com", "https://lonestarcandlesupply.com/login.php?action=create_account", QUESTIONS),
  category: "retail-hobbies",
};
