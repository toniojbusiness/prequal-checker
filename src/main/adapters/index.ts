import { avant } from "./avant";
import { bankOfAmerica } from "./bankOfAmerica";
import { capitalOne } from "./capitalOne";
import { carnival } from "./carnival";
import { carvana } from "./carvana";
import { citi } from "./citi";
import { chase } from "./chase";
import { discover } from "./discover";
import { firstProgress } from "./firstProgress";
import { homeDepot } from "./homeDepot";
import { merrick } from "./merrick";
import { missionLane } from "./missionLane";
import { oneMain } from "./oneMain";
import { opensky } from "./opensky";
import { regions } from "./regions";
import { signups } from "./signups";
import { surge } from "./surge";
import { synchrony } from "./synchrony";
import { truist } from "./truist";
import type { Adapter } from "./types";
import { upgradeLoan } from "./upgradeLoan";
import { usBank } from "./usBank";
import { wellsFargo } from "./wellsFargo";

export const adapters: Adapter[] = [
  capitalOne, discover, carvana, homeDepot, carnival, missionLane, citi, chase, upgradeLoan, wellsFargo, bankOfAmerica, synchrony, usBank, regions, truist, avant, merrick, oneMain, surge, firstProgress, opensky,
  ...signups,
];

export function findAdapter(id: string): Adapter {
  const adapter = adapters.find((a) => a.id === id);
  if (!adapter) throw new Error(`Unknown site "${id}"`);
  return adapter;
}

export function isAllowedUrl(adapter: Adapter, url: string): boolean {
  let host: string;
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "https:") return false;
    host = parsed.hostname;
  } catch {
    return false;
  }
  return adapter.allowedDomains.some((domain) => host === domain || host.endsWith(`.${domain}`));
}
