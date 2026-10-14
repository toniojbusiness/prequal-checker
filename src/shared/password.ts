/**
 * The OneProfile account's password policy, as the user pool enforces it (infra/lib/auth.ts): shown
 * on the sign-up and new-password forms, and checked before a password is sent, so the user hears
 * at once what Cognito would say.
 */
export const PASSWORD_POLICY = "At least 12 characters, with upper and lower case letters, a number and a symbol.";

/** The characters Cognito counts as symbols. */
const SYMBOLS = "^$*.[]{}()?-\"!@#%&/\\,><':;|_~`+= ";

/** What `password` lacks for the policy, in words, or null when it meets it. */
export function passwordProblem(password: string): string | null {
  if (!password) return "Enter a password.";
  if (password !== password.trim()) return "A password can't start or end with a space.";
  const missing = [
    password.length < 12 ? "12 characters" : "",
    /[A-Z]/.test(password) ? "" : "an upper case letter",
    /[a-z]/.test(password) ? "" : "a lower case letter",
    /[0-9]/.test(password) ? "" : "a number",
    [...password].some((c) => SYMBOLS.includes(c)) ? "" : "a symbol",
  ].filter(Boolean);
  if (!missing.length) return null;
  const list = missing.length > 1 ? `${missing.slice(0, -1).join(", ")} and ${missing.at(-1)}` : missing[0];
  return `The password needs ${missing[0] === "12 characters" ? "at least " : ""}${list}.`;
}
