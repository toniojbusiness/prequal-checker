import { check } from "../adapters/questions";
import { sfccSignup } from "./families/sfcc";

/**
 * Babolat, on Salesforce Commerce Cloud: its form also requires a date of birth, a phone and a
 * box agreeing to its Privacy Policy and Website Terms, ticked, and at least one sport
 * preference, for which Tennis is ticked. Its cookie banner is answered "Continue without
 * Accepting".
 */
export default sfccSignup("babolat-signup", "Babolat", "https://www.babolat.com/us/login?action=register", {
  cookies: { reject: /^continue without accepting$/i },
  questions: [
    { id: "termsAgreement", ask: [/\bi have read the babolat privacy policy\b/], controls: ["checkbox"], answer: () => check() },
    // "At least one sport preference is required": Tennis, Padel, Pickleball or Badminton.
    { id: "sportTennis", ask: [/\boptiontennis\b/], controls: ["checkbox"], answer: () => check() },
  ],
});
