import { sfccSignup } from "./families/sfcc";

/** Centinela Feed & Pet Supplies (a Southern California pet food and supplies chain), on Salesforce Commerce Cloud: its create form also asks a phone and the email twice; the newsletter box is left unticked. */
export default {
  ...sfccSignup("centinela-feed-signup", "Centinela Feed & Pet Supplies", "https://www.centinelafeed.com/on/demandware.store/Sites-CentinelaFeed-Site/default/Login-Show"),
  category: "pets",
};
