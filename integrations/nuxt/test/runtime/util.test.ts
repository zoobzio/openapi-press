import type { ClientConfig } from "openapi-press";
import { beforeEach, describe, expect, it } from "vitest";

import {
  mergeConfig,
  resolveCache,
  resolveConfig,
} from "../../src/runtime/util";
import {
  useRequestEvent,
  useRequestHeaders,
  useRuntimeConfig,
} from "../stubs/imports";

/** Flip the build-time `import.meta.server` flag the config resolution branches on. */
const asServer = (server: boolean): void => {
  (globalThis as Record<string, unknown>).__pressServer__ = server;
};

beforeEach(() => {
  useRuntimeConfig.mockReset();
  useRequestHeaders.mockReset();
  useRequestEvent.mockReset();
  asServer(false);
});

describe("resolveConfig", () => {
  it("throws when the named client is not configured", () => {
    useRuntimeConfig.mockReturnValue({
      public: { press: { clients: {} } },
    });
    expect(() => resolveConfig("api")).toThrow(/no client named "api"/);
  });

  it("resolves the proxy prefix as the baseUrl on the client", () => {
    useRuntimeConfig.mockReturnValue({
      public: { press: { clients: { api: { prefix: "/api/core" } } } },
    });
    expect(resolveConfig("api")).toMatchObject({ baseUrl: "/api/core" });
  });

  describe("on the server", () => {
    beforeEach(() => {
      asServer(true);
    });

    it("throws when the client has no upstream host", () => {
      useRuntimeConfig.mockReturnValue({
        public: { press: { clients: { api: { prefix: "/api/core" } } } },
        press: { clients: {} },
      });
      expect(() => resolveConfig("api")).toThrow(/no upstream host/);
    });

    it("points at the host and forwards the caller's credentials", () => {
      useRuntimeConfig.mockReturnValue({
        public: { press: { clients: { api: { prefix: "/api/core" } } } },
        press: { clients: { api: { host: "https://api.internal" } } },
      });
      useRequestHeaders.mockReturnValue({
        cookie: "sid=1",
        authorization: "Bearer t",
      });
      expect(resolveConfig("api")).toMatchObject({
        baseUrl: "https://api.internal",
        headers: { cookie: "sid=1", authorization: "Bearer t" },
      });
    });

    it("drops forwarded headers the request did not carry", () => {
      useRuntimeConfig.mockReturnValue({
        public: { press: { clients: { api: { prefix: "/api/core" } } } },
        press: { clients: { api: { host: "https://api.internal" } } },
      });
      useRequestHeaders.mockReturnValue({
        cookie: "sid=1",
        authorization: undefined,
      });
      expect(resolveConfig("api")).toMatchObject({
        baseUrl: "https://api.internal",
        headers: { cookie: "sid=1" },
      });
    });
  });
});

describe("resolveCache", () => {
  it("keeps one store per client for the app in the browser", () => {
    expect(resolveCache("api")).toBe(resolveCache("api"));
    expect(resolveCache("api")).not.toBe(resolveCache("other"));
  });

  it("keeps one store per client per request on the server", () => {
    asServer(true);
    const first = {};
    const second = {};
    useRequestEvent.mockReturnValue(first);
    const a = resolveCache("api");
    expect(resolveCache("api")).toBe(a);
    expect(resolveCache("other")).not.toBe(a);
    useRequestEvent.mockReturnValue(second);
    expect(resolveCache("api")).not.toBe(a);
  });

  it("never reuses a store on the server outside a request", () => {
    asServer(true);
    useRequestEvent.mockReturnValue(undefined);
    expect(resolveCache("api")).not.toBe(resolveCache("api"));
  });

  it("is part of the resolved environment config", () => {
    useRuntimeConfig.mockReturnValue({
      public: { press: { clients: { api: { prefix: "/api/core" } } } },
    });
    expect(resolveConfig("api").cache).toBe(resolveCache("api"));
  });
});

describe("mergeConfig", () => {
  it("lets the override win on scalar fields", () => {
    expect(mergeConfig({ baseUrl: "a" }, { baseUrl: "b" })).toEqual({
      baseUrl: "b",
    });
  });

  it("keeps the base fields the override omits", () => {
    const base: ClientConfig = { baseUrl: "a", headers: { cookie: "sid=1" } };
    expect(mergeConfig(base, {})).toEqual(base);
  });

  it("merges headers so forwarded credentials survive caller headers", () => {
    const merged = mergeConfig(
      { baseUrl: "a", headers: { cookie: "sid=1" } },
      { headers: { "x-trace": "9" } },
    );
    const headers = new Headers(merged.headers);
    expect(headers.get("cookie")).toBe("sid=1");
    expect(headers.get("x-trace")).toBe("9");
  });

  it("lets a caller header override a base header of the same name", () => {
    const merged = mergeConfig(
      { headers: { "x-env": "prod" } },
      { headers: { "x-env": "canary" } },
    );
    expect(new Headers(merged.headers).get("x-env")).toBe("canary");
  });

  it("uses the override headers alone when the base carries none", () => {
    const merged = mergeConfig(
      { baseUrl: "a" },
      { headers: { "x-only": "1" } },
    );
    expect(merged.headers).toEqual({ "x-only": "1" });
  });
});
