import { choice, type SiteQuestion } from "../adapters/questions";
import { sfccSignup } from "./families/sfcc";

/**
 * Its birth date's three lists, named birthdaymonth, birthdayday and birthdayyear and labelled
 * only "•", which the global birth questions don't read.
 */
const BIRTH_DATE: SiteQuestion[] = [
  { id: "birthMonth", ask: [/customer_birthdaymonth\b/], controls: ["select"], answer: (p) => choice(new RegExp(`^0?${Number(p.dateOfBirth.slice(5, 7))}$`)) },
  { id: "birthDay", ask: [/customer_birthdayday\b/], controls: ["select"], answer: (p) => choice(new RegExp(`^0?${Number(p.dateOfBirth.slice(8, 10))}$`)) },
  { id: "birthYear", ask: [/customer_birthdayyear\b/], controls: ["select"], answer: (p) => choice(new RegExp(`^${p.dateOfBirth.slice(0, 4)}$`)) },
];

/** Titleist, on Salesforce Commerce Cloud, whose account FootJoy (Acushnet's other store) shares: its register form also asks a birth date, a country and a gender; its golf questions are left at "Select..." and its email box unticked. */
export default { ...sfccSignup("titleist-signup", "Titleist (and FootJoy)", "https://www.titleist.com/register", { questions: BIRTH_DATE }), category: "retail-sports" };
