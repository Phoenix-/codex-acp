import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

test("rebuild from the release, isolate later commits and reuse only identical revisions", (t) => {
  const cwd = mkdtempSync(join(tmpdir(), "compose-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const run = (bin, ...args) =>
    execFileSync(bin, args, { cwd, encoding: "utf8", stdio: "pipe" }).trim();
  const git = (...args) => run("git", ...args);
  const write = (file, value) => writeFileSync(join(cwd, file), value);
  const commit = (file, value) => {
    write(file, value);
    git("add", file);
    git("commit", "-qm", file);
    return git("rev-parse", "HEAD");
  };
  git("init", "-q");
  git("config", "user.name", "Test");
  git("config", "user.email", "test@example.org");
  mkdirSync(join(cwd, ".github"));
  const base = commit("package.json", '{"version":"1.0.0"}');
  commit("unreleased", "exclude");
  const patch = commit("feature", "include");
  function compose(commits) {
    write(
      ".github/patches.json",
      JSON.stringify(commits.map((commit) => ({ name: "test", commit, pr: "local" }))),
    );
    run(
      process.execPath,
      fileURLToPath(new URL("./compose.mjs", import.meta.url)),
      "v1.0.0",
      base,
      "result",
    );
    return Object.fromEntries(
      readFileSync(join(cwd, "result"), "utf8")
        .trim()
        .split("\n")
        .map((line) => line.split("=")),
    );
  }
  const first = compose([patch]);
  assert.equal(first.version, "1.0.0-gorynych.1");
  assert.equal(git("ls-tree", "--name-only", first.target), "feature\npackage.json");
  git("tag", "v" + first.version, first.target);
  assert.deepEqual(compose([patch]), first);
  assert.equal(compose([]).version, "1.0.0-gorynych.2");
  assert.throws(() => compose([patch, patch]), /already present/);
  git("checkout", "-q", "--detach", base);
  const conflict = commit("feature", "other");
  assert.throws(() => compose([patch, conflict]), /merge-tree/);
});
