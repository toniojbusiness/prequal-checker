import { choice, leave, text, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Its required phone is three boxes (area code, exchange, line number) and an extension (0, as it must be a number), named
 * b_phone_1 to b_phone_4, whose labels the global phone parts don't all read; its optional cell
 * phone is left empty, as it feeds the order texts.
 */
const QUESTIONS: SiteQuestion[] = [
  { id: "phoneType", ask: [/\bb_phone_type\b/], controls: ["radio"], answer: () => choice(/^united states number$/i) },
  { id: "phoneAreaCode", ask: [/\bb_phone_1\b/], controls: ["text"], answer: (p) => text(digitsOf(p.phone).slice(0, 3)) },
  { id: "phonePrefix", ask: [/\bb_phone_2\b/], controls: ["text"], answer: (p) => text(digitsOf(p.phone).slice(3, 6)) },
  { id: "phoneLineNumber", ask: [/\bb_phone_3\b/], controls: ["text"], answer: (p) => text(digitsOf(p.phone).slice(6, 10)) },
  // Its extension box must hold a number even for a phone without one ("Your contact phone extension has to be a valid number.").
  { id: "phoneExtension", ask: [/\bb_phone_4\b/], controls: ["text"], answer: () => text("0") },
  { id: "cellPhone", ask: [/\bb_cellphone_\d\b/], controls: ["text"], answer: () => leave() },
];

/** The profile's 10-digit US phone, without a leading country code. */
const digitsOf = (phone: string) => phone.replace(/\D/g, "").replace(/^1(?=\d{10}$)/, "");

/**
 * Ava's Flowers, its own site: one create form with the email, password, name, address and a
 * phone; "Create Account" creates the account. Its SMS and promotional-email boxes are left
 * unticked.
 */
export default {
  kind: "signup",
  id: "avasflowers-signup",
  name: "Ava's Flowers",
  startUrl: "https://www.avasflowers.net/account/register",
  allowedDomains: ["avasflowers.net"],
  async fill(ctx) {
    await ctx.cdp.waitFor('input[name="repeat_password"]', 30_000);
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, form: 'form:has(input[name="repeat_password"])', questions: QUESTIONS, maxSteps: 2 });
  },
} satisfies SignupAdapter;
