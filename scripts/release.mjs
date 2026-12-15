#!/usr/bin/env node
/**
 * Release helper:
 *   node scripts/release.mjs 1.0.0     (or: npm run release -- 1.0.0)
 *
 * 1. Checks the branch is main and the working tree is clean
 * 2. Checks the version is greater than the latest tag
 * 3. Bumps manifest.json + package.json + versions.json
 * 4. Runs lint + build + tests (never release red)
 * 5. Commits "release: X.Y.Z" (if anything changed), tags, pushes both
 *
 * The GitHub Actions release workflow triggers on the pushed tag.
 */

import { readFileSync, writeFileSync } from "node:fs";
import { execSync } from "node:child_process";

const version = process.argv[2];

if (!version || !/^\d+\.\d+\.\d+$/.test(version)) {
  console.error("Usage: node scripts/release.mjs <X.Y.Z>");
  process.exit(1);
}

const out = (cmd) => execSync(cmd, { encoding: "utf8" }).trim();
const run = (cmd) => execSync(cmd, { stdio: "inherit" });
const fail = (msg) => {
  console.error(`✗ ${msg}`);
  process.exit(1);
};

// 1. Branch + clean tree
const branch = out("git rev-parse --abbrev-ref HEAD");
if (branch !== "main") fail(`Releases are made from main (current branch: ${branch}).`);
const status = out("git status --porcelain");
if (status) fail(`Working tree is not clean:\n${status}\n\nCommit or stash first.`);

// 2. Never release below the latest tag
const tags = out("git tag -l").split("\n").filter(Boolean);
const latest = tags
  .filter((t) => /^\d+\.\d+\.\d+$/.test(t))
  .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
  .pop();
if (tags.includes(version)) fail(`Tag ${version} already exists.`);
if (latest && version.localeCompare(latest, undefined, { numeric: true }) <= 0) {
  fail(`Version ${version} must be greater than the latest tag ${latest}.`);
}

// 3. Bump the three files
const manifest = JSON.parse(readFileSync("manifest.json", "utf8"));
manifest.version = version;
writeFileSync("manifest.json", JSON.stringify(manifest, null, "\t") + "\n");

const pkg = JSON.parse(readFileSync("package.json", "utf8"));
pkg.version = version;
writeFileSync("package.json", JSON.stringify(pkg, null, "\t") + "\n");

const versions = JSON.parse(readFileSync("versions.json", "utf8"));
versions[version] = manifest.minAppVersion;
const sorted = Object.fromEntries(
  Object.entries(versions).sort((a, b) => a[0].localeCompare(b[0], undefined, { numeric: true })),
);
writeFileSync("versions.json", JSON.stringify(sorted, null, "\t") + "\n");
console.log(`✓ manifest.json, package.json, versions.json at ${version}`);

// 4. Lint + build + tests
try {
  run("npm run lint");
  run("npm run build");
  run("npm test");
} catch {
  run("git checkout -- manifest.json package.json versions.json");
  fail("Lint, build or tests failed — release aborted, bump reverted.");
}

// 5. Commit (only if the bump changed something) + tag + push
run("git add manifest.json package.json versions.json");
if (out("git status --porcelain --untracked-files=no")) {
  run(`git commit -m "release: ${version}"`);
}
run("git push origin main");
run(`git tag ${version}`);
run(`git push origin ${version}`);

let repo = "";
try {
  repo = out("git remote get-url origin").replace(/^git@github\.com:/, "https://github.com/").replace(/\.git$/, "");
} catch {
  /* no remote URL to display */
}
console.log(`\n✓ Released ${version}.`);
console.log("  GitHub Actions is building the release — edit its notes at:");
console.log(`  ${repo}/releases`);
