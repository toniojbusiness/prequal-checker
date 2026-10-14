import { QUESTIONS as GLOBAL_QUESTIONS, text, type SiteQuestion } from "../adapters/questions";
import { waitForBox } from "../adapters/kit/signupSteps";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

const globalQuestion = (id: string) => GLOBAL_QUESTIONS.find((q) => q.id === id)!;

/**
 * Its driver's license step names the license's state "Issuing Authority" and asks its expiration
 * date in month, day and year boxes, answered from the profile's license (Profile.driversLicenseState
 * and driversLicenseExpires, YYYY-MM-DD).
 */
const QUESTIONS: SiteQuestion[] = [
  { ...globalQuestion("driversLicenseState"), ask: [/^issuing authority\b/] },
  { id: "driversLicenseExpiresMonth", ask: [/\bexpiration date-month\b/], controls: ["text"], answer: (p) => (p.driversLicenseExpires ? text(p.driversLicenseExpires.slice(5, 7)) : null) },
  { id: "driversLicenseExpiresDay", ask: [/\bexpiration date-day\b/], controls: ["text"], answer: (p) => (p.driversLicenseExpires ? text(p.driversLicenseExpires.slice(8, 10)) : null) },
  { id: "driversLicenseExpiresYear", ask: [/\bexpiration date-year\b/], controls: ["text"], answer: (p) => (p.driversLicenseExpires ? text(p.driversLicenseExpires.slice(0, 4)) : null) },
];

/**
 * Enterprise Plus, Enterprise Rent-A-Car's free loyalty program (separate from Alamo Insiders):
 * "Enroll to Enterprise Plus" asks first and last name, email twice and password twice, then
 * "Continue" leads to its contact and birth date step, then its driver's license step (a
 * government ID, so not a simple sign-up). Its phone boxes are marked as lists (`role="combobox"`,
 * for the country code beside them) but take the number as typed, so they are filled as plain
 * boxes.
 */
export default {
  kind: "signup",
  id: "enterprise-signup",
  name: "Enterprise Rent-A-Car (Enterprise Plus)",
  startUrl: "https://www.enterprise.com/en/enroll.html",
  allowedDomains: ["enterprise.com"],
  category: "travel",
  asks: ["government-id"],
  async fill(ctx) {
    await waitForBox(ctx, /e-?mail/i);
    return fillSteps(ctx, { next: /^continue$/i, submit: /^(enroll|join|create (my )?account|complete enrollment|submit)$/i, signUp: true, questions: QUESTIONS, maxSteps: 5, async beforePage(c) {
      await c.cdp.evaluate(`document.querySelectorAll('input#phoneNumber[role="combobox"], input#alternativePhoneNumber[role="combobox"]').forEach(e => e.removeAttribute("role"))`);
    } });
  },
} satisfies SignupAdapter;
