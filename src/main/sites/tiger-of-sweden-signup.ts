import { choice } from "../adapters/questions";
import { sfccSignup } from "./families/sfcc";

/**
 * Tiger of Sweden, on Salesforce Commerce Cloud: its form requires a box joining its free Tiger of
 * Sweden Society, which is ticked, and its gender, unmarked but refused empty ("This field is
 * required."), answered "Prefer not to say". Its cookie banner starts with only the essential cookies on,
 * and "Save" keeps it so.
 */
export default sfccSignup("tiger-of-sweden-signup", "Tiger of Sweden", "https://www.tigerofsweden.com/us/en/create-account/", {
  cookies: { reject: /^save$/i },
  questions: [{ id: "gender", ask: [/\bgender\b/], controls: ["radio"], answer: () => choice(/^prefer not to say$/i) }],
});
