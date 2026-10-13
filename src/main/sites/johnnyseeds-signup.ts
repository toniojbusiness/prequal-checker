import { choice, leave, type SiteQuestion } from "../adapters/questions";
import { sfccSignup } from "./families/sfcc";

/** Its required Grower Type, answered "Home Gardener", and its optional growing method, left unchosen. */
const QUESTIONS: SiteQuestion[] = [
  { id: "growerType", ask: [/\bgrower type\b/], controls: ["select"], answer: () => choice(/^home gardener$/i) },
  { id: "growingMethod", ask: [/\bgrowing method\b/], controls: ["select"], answer: () => leave() },
];

/** Johnny's Selected Seeds, on Salesforce Commerce Cloud: its login page's "Create Account" shows the create form (name, an optional company, email and password twice, its grower questions and an e-news box, left unticked). */
export default { ...sfccSignup("johnnyseeds-signup", "Johnny's Selected Seeds", "https://www.johnnyseeds.com/login/", { tab: { link: /^create account$/i }, questions: QUESTIONS }), category: "retail-home" };
