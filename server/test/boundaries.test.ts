import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { describe, it } from "node:test";

const repo = new URL("../..", import.meta.url);
const serverSrc = new URL("../src/", import.meta.url);

describe("boundaries", () => {
  it("keeps local secrets and the personal catalog out of this slice", () => {
    const gitignore = readFileSync(new URL(".gitignore", repo), "utf8");
    assert.match(gitignore, /muse-ui-upgrade\/muse\.local\.json/);
    assert.match(gitignore, /rack\/local-config\.js/);
    assert.match(gitignore, /^\.dev\.vars$/m);
    assert.match(gitignore, /^\.env$/m);

    const migrationDir = new URL("../../supabase/migrations/", import.meta.url);
    const migrations = readdirSync(migrationDir)
      .filter((name) => name.endsWith(".sql"))
      .map((name) => new URL(name, migrationDir));
    const files = walk(serverSrc).concat(migrations);
    const banned = [/muse-ui-upgrade/, /REAL_PRODUCT/, /SUPABASE_SERVICE_ROLE/, /sk_live/, /sk_test/, /payment_intent/];
    for (const file of files) {
      const text = readFileSync(file, "utf8");
      for (const pattern of banned) assert.doesNotMatch(text, pattern, `${file.pathname} matches ${pattern}`);
    }
  });
});

function walk(directory: URL): URL[] {
  const files: URL[] = [];
  for (const name of readdirSync(directory)) {
    const url = new URL(name, directory);
    if (statSync(url).isDirectory()) files.push(...walk(new URL(`${name}/`, directory)));
    else if (name.endsWith(".ts")) files.push(url);
  }
  return files;
}
