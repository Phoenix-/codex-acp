// Run from the fork checkout. Only the temporary index-free Git objects change.
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";

function git(...args) {
  return execFileSync("git", args, { encoding: "utf8" }).trim();
}

const [tag, upstream, output] = process.argv.slice(2);
if (!/^v\d+\.\d+\.\d+$/.test(tag) || !/^[a-f0-9]{40}$/.test(upstream) || !output)
  throw new Error("Usage: node .github/compose.mjs vX.Y.Z <upstream commit SHA> <output file>");
if (JSON.parse(git("show", upstream + ":package.json")).version !== tag.slice(1))
  throw new Error("Upstream package version differs from " + tag);

const patches = JSON.parse(readFileSync(".github/patches.json", "utf8"));
let head = upstream;
const notes = ["Upstream: agentclientprotocol/codex-acp@" + upstream];
for (const { name, commit, pr } of patches) {
  if (
    !/^[a-f0-9]{40}$/.test(commit) ||
    !/^[a-f0-9]{40}$/.test(git("show", "-s", "--format=%P", commit))
  )
    throw new Error("Expected one pinned, single-parent commit for " + name);
  console.error("Applying", name, commit);
  // A three-way cherry-pick of just this commit, even if its parent is newer than the tag.
  const tree = git("merge-tree", "--write-tree", "--merge-base=" + commit + "^", head, commit);
  if (tree === git("rev-parse", head + "^{tree}"))
    throw new Error(name + " is already present. Review and remove the redundant patch.");
  head = git("commit-tree", tree, "-p", head, "-m", name + " (" + commit + ")");
  notes.push(name + ": " + commit + " (" + pr + ")");
}

const tree = git("rev-parse", head + "^{tree}");
const prefix = tag + "-gorynych.";
const tags = git("tag", "--list", prefix + "*", "--sort=-version:refname").split("\n");
const last = tags.find((value) => /^\d+$/.test(value.slice(prefix.length)));
const recipe = notes.join("\n");
const unchanged =
  last &&
  git("show", "-s", "--format=%B", last) === recipe &&
  git("rev-parse", last + "^{tree}") === tree;
const revision = last ? Number(last.slice(prefix.length)) + (unchanged ? 0 : 1) : 1;
const version = prefix.slice(1) + revision;
const target = unchanged
  ? git("rev-parse", last + "^{commit}")
  : git("commit-tree", tree, "-p", upstream, "-m", recipe);
writeFileSync(
  output,
  ["tree=" + tree, "target=" + target, "upstream=" + upstream, "version=" + version].join("\n") +
    "\n",
);
