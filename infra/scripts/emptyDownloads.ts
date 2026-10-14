import { execFileSync } from "node:child_process";

/**
 * Empties dev's downloads bucket (lib/distribution.ts), every version of every object, so that
 * `npm run destroy:dev` can delete it: CloudFormation leaves a bucket that isn't empty. Dev alone:
 * staging's and prod's buckets are kept, with what customers' apps update from. Uses the AWS CLI
 * with the profile at hand (AWS_PROFILE), as the deploy does.
 *
 *   node scripts/emptyDownloads.ts dev
 */

const env = process.argv[2];
if (env !== "dev") throw new Error(`Only dev's downloads bucket is ever emptied, not "${String(env)}"'s`);

const aws = (...args: string[]): string => execFileSync("aws", [...args, "--output", "json"], { encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] });

let bucket: string | undefined;
try {
  const stacks = JSON.parse(aws("cloudformation", "describe-stacks", "--stack-name", "PrequalChecker-dev")) as { Stacks: { Outputs?: { OutputKey: string; OutputValue: string }[] }[] };
  bucket = stacks.Stacks[0]?.Outputs?.find((output) => output.OutputKey === "DownloadsBucketName")?.OutputValue;
} catch {
  console.log("PrequalChecker-dev isn't deployed: nothing to empty");
  process.exit(0);
}
if (!bucket) {
  console.log("PrequalChecker-dev has no downloads bucket: nothing to empty");
  process.exit(0);
}

let removed = 0;
for (;;) {
  const page = JSON.parse(aws("s3api", "list-object-versions", "--bucket", bucket, "--max-items", "1000")) as { Versions?: { Key: string; VersionId: string }[]; DeleteMarkers?: { Key: string; VersionId: string }[] };
  const objects = [...(page.Versions ?? []), ...(page.DeleteMarkers ?? [])].map(({ Key, VersionId }) => ({ Key, VersionId }));
  if (!objects.length) break;
  aws("s3api", "delete-objects", "--bucket", bucket, "--delete", JSON.stringify({ Objects: objects, Quiet: true }));
  removed += objects.length;
}
console.log(`${bucket}: ${removed} object versions removed`);
