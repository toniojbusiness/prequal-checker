import { GetSecretValueCommand, SecretsManagerClient } from "@aws-sdk/client-secrets-manager";
import { createHmac } from "node:crypto";

/**
 * Which computer a trial started on, so that a computer has one trial whichever account it is
 * signed in to, and deleting the app's data doesn't give it another. The app sends a machine key
 * (X-Machine-Key): an HMAC-SHA256 of the operating system's machine id, made on the computer, never
 * the id itself. The backend keeps only its own HMAC of that, with a secret of its own
 * (FINGERPRINT_SECRET_ARN, in Secrets Manager), so the table can't be matched to a computer's id
 * even by someone who has the app's key and the id.
 */

/** The TRIALCOMPUTER# key of the computer whose machine key is `machineKey`, with the backend's `secret`. */
export function computerKeyOf(machineKey: string, secret: string): string {
  return createHmac("sha256", secret).update(`trial-computer:${machineKey}`).digest("base64url");
}

/** What reads the secret: Secrets Manager's client, or a test's stand-in. */
export interface SecretReader {
  send(command: GetSecretValueCommand): Promise<{ SecretString?: string }>;
}

let secret: Promise<string> | undefined;

/** The backend's fingerprint secret, read once a container (and again after a failed read). */
export function fingerprintSecret(env: NodeJS.ProcessEnv = process.env, client: SecretReader = new SecretsManagerClient({})): Promise<string> {
  secret ??= (async () => {
    if (!env.FINGERPRINT_SECRET_ARN) throw new Error("FINGERPRINT_SECRET_ARN isn't set: the infrastructure gives it to the functions that key computers");
    const { SecretString } = await client.send(new GetSecretValueCommand({ SecretId: env.FINGERPRINT_SECRET_ARN }));
    if (!SecretString || SecretString.length < 32) throw new Error("The fingerprint secret is missing or too short");
    return SecretString;
  })().catch((err: unknown) => {
    secret = undefined;
    throw err;
  });
  return secret;
}

/** The computer key of `machineKey`, with the secret the infrastructure names. */
export async function computerKeyFromEnvironment(machineKey: string): Promise<string> {
  return computerKeyOf(machineKey, await fingerprintSecret());
}
