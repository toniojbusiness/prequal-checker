import { app } from "electron";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { type AppLanguage, isLanguage, languageFor, setLanguage } from "../shared/i18n";
import { writeAtomic } from "./files";

/**
 * The app's language (src/shared/i18n.ts): the one chosen in Settings or on the sign-in screen,
 * kept for the computer like the theme (it is chosen before anyone signs in), else the computer's
 * own where the app has it, else English.
 */

function languagePath(): string {
  return path.join(app.getPath("userData"), "language.json");
}

/** The language chosen here, or null where none was. */
function savedLanguage(): AppLanguage | null {
  try {
    if (!existsSync(languagePath())) return null;
    const language: unknown = JSON.parse(readFileSync(languagePath(), "utf8")).language;
    return isLanguage(language) ? language : null;
  } catch (err) {
    console.warn("Couldn't read the saved language:", err);
    return null;
  }
}

/** The computer's language, where the app has it: else English. */
export function systemLanguage(): AppLanguage {
  return languageFor(app.getPreferredSystemLanguages());
}

/** Takes the saved language, or the computer's, for the main process's own words (the menu, notifications). */
export function loadLanguage(): AppLanguage {
  const language = savedLanguage() ?? systemLanguage();
  setLanguage(language);
  return language;
}

export function saveLanguage(language: AppLanguage): void {
  setLanguage(language);
  writeAtomic(languagePath(), JSON.stringify({ language }), 0o644);
}
