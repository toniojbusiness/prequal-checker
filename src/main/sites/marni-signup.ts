import { sfccSignup } from "./families/sfcc";

/** Marni, on Salesforce Commerce Cloud: its cookie note is answered "Continue without accepting"; its form also requires a phone, a birth date and a gender, and "Sign up" creates the account. */
export default sfccSignup("marni-signup", "Marni", "https://www.marni.com/en-us/signup?action=register", {
  cookies: { reject: /^continue without accepting$/i, timeoutMs: 8000 },
});
