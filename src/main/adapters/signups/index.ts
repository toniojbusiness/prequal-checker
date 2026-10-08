import type { Adapter } from "../types";
import { sephora } from "./sephora";

/** Site account sign-ups, one file per site (or per brand family sharing one account). */
export const signups: Adapter[] = [sephora];
