import type { SignupAdapter } from "../adapters/types";
import { anfJoin } from "./families/anf-join";

/** A Hollister House Rewards account (free); see anfJoin for the form. */
export default {
  kind: "signup",
  id: "hollister-signup",
  name: "Hollister",
  startUrl: "https://www.hollisterco.com/shop/us",
  allowedDomains: ["hollisterco.com"],
  // Seen in a real run: the join button leads to a code the site emails, typed by Gmail.
  emailed: { from: ["hollisterco.com"] },
  fill: (ctx) => anfJoin(ctx, /^join hollister house rewards$/i),
} satisfies SignupAdapter;
