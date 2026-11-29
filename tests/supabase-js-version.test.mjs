import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

// The auth/session reliability fixes this app relies on landed in
// @supabase/supabase-js 2.119.2. Resolving an older release silently
// reintroduces them, so the declared dependency floor is guarded here.
const MINIMUM = [2, 119, 2];

const repoRoot = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const pkg = JSON.parse(
  readFileSync(path.join(repoRoot, "package.json"), "utf8"),
);

test("@supabase/supabase-js resolves at or above 2.119.2", () => {
  const range = pkg.dependencies?.["@supabase/supabase-js"];
  assert.ok(range, "package.json must declare @supabase/supabase-js");

  const match = /^(?:[\^~><=]+\s*)?(\d+)\.(\d+)\.(\d+)/.exec(range.trim());
  assert.ok(match, `unexpected version range: ${range}`);

  const version = match.slice(1).map(Number);
  const atLeastMinimum =
    version[0] > MINIMUM[0] ||
    (version[0] === MINIMUM[0] &&
      (version[1] > MINIMUM[1] ||
        (version[1] === MINIMUM[1] && version[2] >= MINIMUM[2])));

  assert.ok(
    atLeastMinimum,
    `@supabase/supabase-js must be >= ${MINIMUM.join(".")}, found ${range}`,
  );
});
