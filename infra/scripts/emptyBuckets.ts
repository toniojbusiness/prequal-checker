import { execFileSync } from "node:child_process";

/**
 * Empties dev's buckets, the downloads (lib/distribution.ts), the site catalog's (lib/sites.ts) and
 * the problem reports' (lib/reports.ts) and the backups' (lib/backups.ts), every version of every object, so that `npm run destroy:dev` can delete them: CloudFormation
 * leaves a bucket that isn't empty. Dev alone: staging's and prod's buckets are kept, with what
 * customers' apps update from and load their sites from, and their backups. Uses the AWS CLI with the profile at hand
 * (AWS_PROFILE), as the deploy does.
 *
 *   node scripts/emptyBuckets.ts dev
 */

const env = process.argv[2];
if (env !== "dev") throw new Error(`Only dev's buckets are ever emptied, not "${String(env)}"'s`);

const aws = (...args: string[]): string => execFileSync("aws", [...args, "--output", "json"], { encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] });

let outputs: { OutputKey: string; OutputValue: string }[] = [];
try {
  const stacks = JSON.parse(aws("cloudformation", "describe-stacks", "--stack-name", "PrequalChecker-dev")) as { Stacks: { Outputs?: { OutputKey: string; OutputValue: string }[] }[] };
  outputs = stacks.Stacks[0]?.Outputs ?? [];
} catch {
  console.log("PrequalChecker-dev isn't deployed: nothing to empty");
  process.exit(0);
}

for (const name of ["DownloadsBucketName", "CatalogBucketName", "ReportsBucketName", "BackupBucketName"]) {
  const bucket = outputs.find((output) => output.OutputKey === name)?.OutputValue;
  if (!bucket) {
    console.log(`PrequalChecker-dev has no ${name}: nothing to empty`);
    continue;
  }
  empty(bucket);
}

function empty(bucket: string): void {
  let removed = 0;
  for (;;) {
    const page = JSON.parse(aws("s3api", "list-object-versions", "--bucket", bucket, "--max-items", "1000")) as { Versions?: { Key: string; VersionId: string }[]; DeleteMarkers?: { Key: string; VersionId: string }[] };
    const objects = [...(page.Versions ?? []), ...(page.DeleteMarkers ?? [])].map(({ Key, VersionId }) => ({ Key, VersionId }));
    if (!objects.length) break;
    aws("s3api", "delete-objects", "--bucket", bucket, "--delete", JSON.stringify({ Objects: objects, Quiet: true }));
    removed += objects.length;
  }
  console.log(`${bucket}: ${removed} object versions removed`);
}
