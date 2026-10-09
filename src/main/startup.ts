import { app } from "electron";

/**
 * Until the app has started, an error ends it with a message and exit code 1. Electron would
 * otherwise show it in a dialog and keep running, so `electron . --list-sites`, and the scripts
 * that run it, would hang on a site file that throws as it loads. main.ts imports this first, so
 * it is in place before any other module runs. Command-line runs (--test-run, --explore) keep it
 * to the end.
 */
function fail(err: unknown): void {
  console.error("Prequal Checker stopped on an error:", err);
  app.exit(1);
}

process.on("uncaughtException", fail);
process.on("unhandledRejection", fail);

/** The window is up: from here on errors get Electron's own handling. */
export function started(): void {
  process.off("uncaughtException", fail);
  process.off("unhandledRejection", fail);
}
