import { choice, type SiteQuestion } from "../adapters/questions";
import { sfccSignup, TICK_MARKETING_OPT_OUT } from "./families/sfcc";

/**
 * Its required title is one radio button labelled only "Mr / Ms", which the global title question
 * doesn't read: chosen for a profile whose title is Mr or Ms, and a site question otherwise.
 */
const TITLE: SiteQuestion = {
  id: "namePrefix",
  ask: [/customer_title_title\b/],
  controls: ["radio"],
  answer: (p) => (p.namePrefix === "mr" ? choice(/\bmr\b/i) : p.namePrefix === "ms" ? choice(/\bms\b/i) : null),
};

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/**
 * Its birth date's three lists (Day 01-31, month Jan-Dec, year), named only birth_birthDay,
 * birth_birthMonth and birth_birthYear, which the global birth questions don't read: unmarked, but
 * the store turns the form down with "Please select valid Date of birth." when they are empty.
 */
const BIRTH_DATE: SiteQuestion[] = [
  { id: "birthDay", ask: [/customer_birth_birthday\b/], controls: ["select"], answer: (p) => choice(new RegExp(`^${p.dateOfBirth.slice(8, 10)}$`)) },
  { id: "birthMonth", ask: [/customer_birth_birthmonth\b/], controls: ["select"], answer: (p) => choice(new RegExp(`^${MONTHS[Number(p.dateOfBirth.slice(5, 7)) - 1]}$`, "i")) },
  { id: "birthYear", ask: [/customer_birth_birthyear\b/], controls: ["select"], answer: (p) => choice(new RegExp(`^${p.dateOfBirth.slice(0, 4)}$`)) },
];

/** Chloé, on Salesforce Commerce Cloud: its cookie banner is answered "Allow technical cookies", its form asks for a title (Mr / Ms) and a birth date, and its marketing opt-out box is ticked. */
export default { ...sfccSignup("chloe-signup", "Chloé", "https://www.chloe.com/en-us/login?action=register", {
  cookies: { reject: /^allow technical cookies$/i },
  questions: [TITLE, ...BIRTH_DATE, TICK_MARKETING_OPT_OUT],
}), category: "retail-apparel" };
