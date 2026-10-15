import { audienceviewSignup } from "./families/audienceview";

/** Duke Tickets (Duke University's box office, Durham, North Carolina): its box-office account, on AudienceView Unlimited (families/audienceview.ts). Its create button is "Continue/Checkout", which saves the account with an empty cart. */
export default audienceviewSignup("duketickets-signup", "Duke Tickets", "tickets.duke.edu", "duke.edu", /^continue\/checkout$/i);
