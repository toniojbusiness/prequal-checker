import type { SignupAdapter } from "../types";
import { anfJoin } from "./anfJoin";

/** A Hollister House Rewards account (free); see anfJoin for the form. */
export const hollister: SignupAdapter = {
  kind: "signup",
  id: "hollister-signup",
  name: "Hollister",
  startUrl: "https://www.hollisterco.com/shop/us",
  allowedDomains: ["hollisterco.com"],
  fill: (ctx) => anfJoin(ctx, /^join hollister house rewards$/i),
};
