import type { SignupAdapter } from "../adapters/types";
import { anfJoin } from "./families/anf-join";

/** A myAbercrombie account (free rewards membership); see anfJoin for the form. */
export default {
  kind: "signup",
  id: "abercrombie-signup",
  name: "Abercrombie & Fitch",
  startUrl: "https://www.abercrombie.com/shop/us",
  allowedDomains: ["abercrombie.com"],
  // Seen in a real run: the join button leads to a code the site emails, typed by Gmail.
  emailed: { from: ["abercrombie.com"] },
  fill: (ctx) => anfJoin(ctx, /^join myabercrombie$/i),
} satisfies SignupAdapter;
