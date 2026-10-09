import { leave, type SiteQuestion } from "../questions";

/**
 * Leaves the optional phone of a Salesforce Commerce Cloud create-account form
 * (dwfrm_profile_customer_phone) empty, for stores where a number does more than fill the box: it
 * opens a marketing-texts box (Deckers Brands' login.js) or makes one required (Benefit), consents
 * to marketing calls and texts at that number (Michael Kors' email list box), or feeds a
 * verify-your-number step that texts a code (Tapestry). Not every such store: Fossil's and
 * Converse's phones unlock nothing and are filled. Say in the site's doc comment which it is.
 */
export const LEAVE_SFCC_PHONE: SiteQuestion = {
  id: "optionalPhone",
  ask: [/\bdwfrm_profile_customer_phone\b/],
  controls: ["text"],
  answer: () => leave(),
};
