import type { SignupAdapter } from "../types";
import { anfJoin } from "./anfJoin";

/** A myAbercrombie account (free rewards membership); see anfJoin for the form. */
export const abercrombie: SignupAdapter = {
  kind: "signup",
  id: "abercrombie-signup",
  name: "Abercrombie & Fitch",
  startUrl: "https://www.abercrombie.com/shop/us",
  allowedDomains: ["abercrombie.com"],
  fill: (ctx) => anfJoin(ctx, /^join myabercrombie$/i),
};
