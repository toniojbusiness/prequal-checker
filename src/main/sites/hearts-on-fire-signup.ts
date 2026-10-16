import { leave, type SiteQuestion } from "../adapters/questions";
import { sfccSignup } from "./families/sfcc";

/** Hearts on Fire (diamond jewelry), on Salesforce Commerce Cloud: its create button reads "Create Your Account", and its optional birthday lists are left empty. */
export default {
  ...sfccSignup("hearts-on-fire-signup", "Hearts on Fire", "https://www.heartsonfire.com/en/login", {
    submit: /^create your account$/i,
    questions: [{ id: "birthday", ask: [/\bbirthday\b/i, /^(day|month)$/i], controls: ["select"], answer: () => leave() }] satisfies SiteQuestion[],
  }),
  category: "retail-jewelry",
};
