import { addCatalog } from "../i18n";
import { APP } from "./app";
import { GMAIL_GUIDE } from "./gmailGuide";
import { MESSAGES } from "./messages";
import { RELEASE_NOTES } from "./releaseNotes";

/** Every catalog the desktop app shows from: its sidebar's, its main process's messages, the Gmail guide's and the release notes'. */
export const DESKTOP_CATALOGS = [APP, MESSAGES, GMAIL_GUIDE, RELEASE_NOTES] as const;

export function addDesktopCatalogs(): void {
  for (const catalog of DESKTOP_CATALOGS) addCatalog(catalog);
}
