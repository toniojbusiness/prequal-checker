import type { Adapter } from "../types";
import { celebrityCruises } from "./celebrityCruises";
import { royalCaribbean } from "./royalCaribbean";
import { sephora } from "./sephora";
import { target } from "./target";

/** Site account sign-ups, one file per site (or per brand family sharing one account), one per line. */
export const signups: Adapter[] = [
  sephora,
  royalCaribbean,
  target,
  celebrityCruises,
];
