import type { Adapter } from "../types";
import { royalCaribbean } from "./royalCaribbean";
import { sephora } from "./sephora";
import { target } from "./target";
import { aeropostale } from "./aeropostale";
import { zumiez } from "./zumiez";
import { americanEagle } from "./americanEagle";

/** Site account sign-ups, one file per site (or per brand family sharing one account), one per line. */
export const signups: Adapter[] = [
  sephora,
  royalCaribbean,
  target,
  aeropostale,
  zumiez,
  americanEagle,
];
