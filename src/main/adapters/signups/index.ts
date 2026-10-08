import type { Adapter } from "../types";
import { forever21 } from "./forever21";
import { royalCaribbean } from "./royalCaribbean";
import { sephora } from "./sephora";
import { target } from "./target";

/** Site account sign-ups, one file per site (or per brand family sharing one account), one per line. */
export const signups: Adapter[] = [
  sephora,
  royalCaribbean,
  target,
  forever21,
];
