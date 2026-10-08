import type { Adapter } from "../types";
import { royalCaribbean } from "./royalCaribbean";
import { sephora } from "./sephora";
import { target } from "./target";
import { rei } from "./rei";
import { dicks } from "./dicks";
import { footLocker } from "./footLocker";
import { finishLine } from "./finishLine";
import { journeys } from "./journeys";
import { famousFootwear } from "./famousFootwear";

/** Site account sign-ups, one file per site (or per brand family sharing one account), one per line. */
export const signups: Adapter[] = [
  sephora,
  royalCaribbean,
  target,
  rei,
  dicks,
  footLocker,
  finishLine,
  journeys,
  famousFootwear,
];
