import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

/** The backend package (../backend), whose handlers the stack's functions run. */
const BACKEND = path.resolve(import.meta.dirname, "../../backend");

export interface BackendCode {
  /** The folder each function's code is in: dist/<name>, as backend/build.mjs bundles it. */
  folder(name: string): string;
  /** backend/package.json's version, which GET /health reports. */
  version: string;
}

let built: BackendCode | undefined;

/**
 * The backend's handlers, bundled afresh (backend/build.mjs, once a process), so a synth or
 * deploy never ships an older build than the sources it was run with.
 */
export function backendCode(): BackendCode {
  if (built) return built;
  if (!existsSync(path.join(BACKEND, "node_modules"))) throw new Error(`The backend's packages aren't installed: run npm ci in ${BACKEND}`);
  execFileSync(process.execPath, ["build.mjs"], { cwd: BACKEND, stdio: ["ignore", "ignore", "inherit"] });
  const { version } = JSON.parse(readFileSync(path.join(BACKEND, "package.json"), "utf8")) as { version: string };
  built = {
    folder: (name) => {
      const folder = path.join(BACKEND, "dist", name);
      if (!existsSync(path.join(folder, "index.mjs"))) throw new Error(`backend/src/handlers has no ${name}.ts`);
      return folder;
    },
    version,
  };
  return built;
}
