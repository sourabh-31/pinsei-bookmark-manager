import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createClient } from "@supabase/supabase-js";

const repoRoot = path.dirname(path.dirname(fileURLToPath(import.meta.url)));

// Reproduction for the @supabase/supabase-js API change between 2.112.4 and
// 2.119.2: since auth-js's first release after v2.118.0, a failed signOut()
// with the default "global" scope no longer clears the local session — the
// error is returned, no SIGNED_OUT event fires, and the user stays signed in.
// The documented replacement for a "Sign out" button is to fall back to
// signOut({ scope: "local" }), which signs this device out regardless of the
// network.

test("a failed global sign-out keeps the local session and returns the error", async () => {
  // In-memory storage so the test needs no browser or cookie storage.
  const map = new Map();
  const storage = {
    getItem: (key) => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => map.set(key, String(value)),
    removeItem: (key) => map.delete(key),
  };

  // Fetch stub: every request fails the way an unreachable Auth server would.
  const calls = [];
  const fetchStub = async (url, init) => {
    calls.push({ url: String(url), method: init?.method ?? "GET" });
    return new Response(JSON.stringify({ msg: "server error", code: 500 }), {
      status: 500,
      headers: { "Content-Type": "application/json" },
    });
  };

  const supabase = createClient("http://127.0.0.1:54321", "test-api-key", {
    global: { fetch: fetchStub },
    auth: {
      storage,
      storageKey: "test-auth-token",
      autoRefreshToken: false,
      persistSession: true,
      detectSessionInUrl: false,
    },
  });

  // Seed the session directly into storage, in the shape auth-js persists:
  // access_token, refresh_token and a future expires_at (in seconds).
  const session = {
    access_token: "test-access-token",
    refresh_token: "test-refresh-token",
    token_type: "bearer",
    expires_in: 3600,
    expires_at: Math.floor(Date.now() / 1000) + 3600,
    user: {
      id: "test-user-id",
      aud: "authenticated",
      role: "authenticated",
      email: "test@example.com",
      app_metadata: { provider: "email" },
      user_metadata: {},
      created_at: "2026-01-01T00:00:00Z",
      updated_at: "2026-01-01T00:00:00Z",
    },
  };
  await storage.setItem("test-auth-token", JSON.stringify(session));

  const events = [];
  supabase.auth.onAuthStateChange((event) => events.push(event));

  const { data: before, error: beforeError } = await supabase.auth.getSession();
  assert.equal(beforeError, null, "the seeded session must be readable");
  assert.ok(before.session, "the seeded session must be returned by getSession()");

  const { error } = await supabase.auth.signOut();
  assert.ok(error, "a failed global sign-out must return an error");
  assert.ok(
    calls.some((call) => call.url.includes("/logout")),
    "the global sign-out must have reached the Auth server through the fetch stub",
  );
  assert.ok(
    map.has("test-auth-token"),
    "a failed global sign-out must keep the local session",
  );
  assert.ok(
    !events.includes("SIGNED_OUT"),
    "a failed global sign-out must not fire SIGNED_OUT",
  );

  // The documented replacement: the "local" scope removes the session before
  // the revoke request, so this device signs out even when the server is
  // unreachable.
  await supabase.auth.signOut({ scope: "local" });
  assert.ok(
    !map.has("test-auth-token"),
    "a local-scope sign-out must clear the local session even when the server is unreachable",
  );
  assert.ok(
    events.includes("SIGNED_OUT"),
    "a local-scope sign-out must fire SIGNED_OUT",
  );
});

test("signOut() in the app falls back to the local scope when the global call fails", () => {
  const source = readFileSync(path.join(repoRoot, "src/lib/api.ts"), "utf8");
  // Strip comments so the check reads code, not prose.
  const code = source
    .replace(/\/\*[\s\S]*?\*\//g, " ")
    .replace(/^[ \t]*\/\/.*$/gm, " ");

  const signOutFn = /export\s+async\s+function\s+signOut\s*\(/.exec(code);
  assert.ok(
    signOutFn,
    "src/lib/api.ts must export an async signOut() function",
  );

  const plainCall = code.indexOf("supabase.auth.signOut()", signOutFn.index);
  assert.ok(
    plainCall !== -1,
    "signOut() must first attempt the default (global) sign-out",
  );

  const fallback =
    code.indexOf('signOut({ scope: "local" })', plainCall) !== -1
      ? code.indexOf('signOut({ scope: "local" })', plainCall)
      : code.indexOf("signOut({ scope: 'local' })", plainCall);
  assert.ok(
    fallback !== -1,
    "signOut() must fall back to signOut({ scope: 'local' }) after the global call returns an error",
  );
});
