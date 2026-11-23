import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createSupabaseDb } from "../src/supabase-db.ts";
import { AuthTokenError, refreshSupabaseSession } from "../src/supabase-auth.ts";

const USER = "11111111-1111-4111-8111-111111111111";

function strictFetch(): { install: () => void; restore: () => void; receiver: () => unknown } {
  const original = globalThis.fetch;
  let receiver: unknown = "missing";
  const impl = function (this: unknown) {
    receiver = this;
    if (this !== globalThis) {
      throw new TypeError("Illegal invocation: function called with incorrect this reference");
    }
    return Promise.resolve(new Response("[]", { status: 200, headers: { "content-type": "application/json" } }));
  } as typeof fetch;
  return {
    install() {
      globalThis.fetch = impl;
    },
    restore() {
      globalThis.fetch = original;
    },
    receiver() {
      return receiver;
    },
  };
}

describe("default fetch binding", () => {
  it("loads the storefront client without detaching fetch", async () => {
    const stub = strictFetch();
    stub.install();
    try {
      const db = createSupabaseDb({
        supabaseUrl: "https://project.supabase.co",
        anonKey: "anon-public-key",
        accessToken: "a".repeat(24),
      });
      assert.equal(await db.getProfile(), null);
      assert.equal(stub.receiver(), globalThis);
    } finally {
      stub.restore();
    }
  });

  it("refreshes a session without detaching fetch", async () => {
    const stub = strictFetch();
    stub.install();
    globalThis.fetch = function (this: unknown) {
      if (this !== globalThis) {
        throw new TypeError("Illegal invocation: function called with incorrect this reference");
      }
      return Promise.resolve(new Response("{}", { status: 401 }));
    } as typeof fetch;
    try {
      await assert.rejects(
        () => refreshSupabaseSession({
          supabaseUrl: "https://project.supabase.co",
          anonKey: "anon-public-key",
          props: {
            userId: USER,
            supabaseAccessToken: "a".repeat(24),
            supabaseRefreshToken: "r".repeat(12),
            supabaseAccessTokenExpiresAt: 0,
          },
        }),
        (error: unknown) => error instanceof AuthTokenError,
      );
    } finally {
      stub.restore();
    }
  });
});
