import { execFile } from "node:child_process";
import { createHmac } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";

/**
 * This computer, as the backend tells one computer's free trial from another's
 * (docs/aws-architecture.md, "Phase 4"): a machine key, an HMAC-SHA256 of the operating system's
 * own machine id (IOPlatformUUID on macOS, MachineGuid on Windows, /etc/machine-id on Linux) with
 * a key of the app's, made here in the main process. The id itself never leaves this module: it
 * isn't sent, kept or logged, and the backend keys the machine key again with a secret of its own
 * before it stores anything. Deleting the app's data or installing it again gives the same key;
 * another computer gives another. Sent as X-Machine-Key with every signed-in request.
 */

/** The HMAC's key: not a secret (it is in every copy of the app), but OneProfile's own, so the key says nothing outside it. */
const APP_KEY = "OneProfile machine key v1";

/** A machine id as the operating systems write them: a UUID (macOS, Windows) or 32 hex digits (Linux). */
const MACHINE_ID = /^(?:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|[0-9a-f]{32})$/;

/** The machine key of `machineId`: base64url, 43 characters. */
export function machineKeyOf(machineId: string): string {
  return createHmac("sha256", APP_KEY).update(machineId.trim().toLowerCase()).digest("base64url");
}

/** How a machine id is read: a command's output, or a file's text. Tests give their own. */
export interface MachineIdSources {
  run(file: string, args: string[]): Promise<string>;
  read(file: string): Promise<string>;
}

const system: MachineIdSources = {
  run: (file, args) =>
    new Promise((resolve, reject) => execFile(file, args, { timeout: 5000, windowsHide: true, encoding: "utf8" }, (err, stdout) => (err ? reject(err) : resolve(stdout)))),
  read: (file) => readFile(file, "utf8"),
};

/** This computer's machine id, lower case, or null where it can't be read. */
export async function machineIdOf(platform: NodeJS.Platform = process.platform, sources: MachineIdSources = system): Promise<string | null> {
  const id = (text: string | undefined) => {
    const value = text?.trim().toLowerCase();
    return value && MACHINE_ID.test(value) ? value : null;
  };
  try {
    if (platform === "darwin") return id(/"IOPlatformUUID"\s*=\s*"([^"]+)"/.exec(await sources.run("/usr/sbin/ioreg", ["-rd1", "-c", "IOPlatformExpertDevice"]))?.[1]);
    if (platform === "win32") {
      // The 64-bit registry's, whichever the process is: a 32-bit view has no MachineGuid of its own.
      const reg = path.win32.join(process.env.SystemRoot ?? "C:\\Windows", "System32", "reg.exe");
      return id(/MachineGuid\s+REG_SZ\s+(\S+)/.exec(await sources.run(reg, ["query", "HKLM\\SOFTWARE\\Microsoft\\Cryptography", "/v", "MachineGuid", "/reg:64"]))?.[1]);
    }
    for (const file of ["/etc/machine-id", "/var/lib/dbus/machine-id"]) {
      const found = id(await sources.read(file).catch(() => undefined));
      if (found) return found;
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * The machine key, read once a process; null where the machine id can't be read (no trial can
 * start then: the backend says so). A failed read is tried again at the next request.
 */
export function machineKeyReader(read: () => Promise<string | null> = () => machineIdOf()): () => Promise<string | null> {
  let key: Promise<string | null> | null = null;
  return () => {
    key ??= read()
      .catch(() => null)
      .then((id) => {
        if (!id) key = null;
        return id && machineKeyOf(id);
      });
    return key;
  };
}
