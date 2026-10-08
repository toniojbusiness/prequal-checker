import type { Adapter } from "../types";
import { royalCaribbean } from "./royalCaribbean";
import { sephora } from "./sephora";
import { target } from "./target";
import { bestBuy } from "./bestBuy";
import { homeDepotSignup } from "./homeDepotSignup";
import { costco } from "./costco";
import { walgreens } from "./walgreens";
import { riteAid } from "./riteAid";

/** Site account sign-ups, one file per site (or per brand family sharing one account), one per line. */
export const signups: Adapter[] = [
  sephora,
  royalCaribbean,
  target,
  bestBuy,
  homeDepotSignup,
  costco,
  walgreens,
  riteAid,
];
