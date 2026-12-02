import {
  AbortError,
  NetworkError,
  NotFoundError,
  RateLimitError,
  ServerError,
  TimeoutError,
} from "@openapi-press/error";
import { describe, expect, it } from "vitest";

import { DEFAULT_RETRY } from "../src/constant";
import { defineWrapper } from "../src/service";
import {
  backoff,
  callKey,
  isTransient,
  memoryCache,
  missingRequirements,
} from "../src/util";

const init = { message: "x", method: "get", path: "/" };
const httpInit = { ...init, status: 503, code: "HTTP_503" };

describe("isTransient", () => {
  it("accepts server failures, backpressure, and network failures", () => {
    expect(isTransient(new ServerError(httpInit))).toBe(true);
    expect(isTransient(new RateLimitError({ ...httpInit, status: 429 }))).toBe(
      true,
    );
    expect(isTransient(new NetworkError(init))).toBe(true);
  });

  it("rejects caller intent and definitive responses", () => {
    expect(isTransient(new AbortError(init))).toBe(false);
    expect(isTransient(new TimeoutError(init))).toBe(false);
    expect(isTransient(new NotFoundError({ ...httpInit, status: 404 }))).toBe(
      false,
    );
    expect(isTransient(new Error("plain"))).toBe(false);
    expect(isTransient("not an error")).toBe(false);
  });
});

describe("backoff", () => {
  it("doubles the base delay per retry", () => {
    const policy = { ...DEFAULT_RETRY, backoffMs: 200 };
    expect(backoff(policy, 1)).toBe(200);
    expect(backoff(policy, 2)).toBe(400);
    expect(backoff(policy, 3)).toBe(800);
  });
});

describe("callKey", () => {
  it("keys on the endpoint and the serialized args", () => {
    const meta = { method: "get", path: "/users/{user_id}" };
    expect(callKey(meta, ["u1"])).toBe('get /users/{user_id} ["u1"]');
    expect(callKey(meta, ["u1"])).toBe(callKey(meta, ["u1"]));
    expect(callKey(meta, ["u2"])).not.toBe(callKey(meta, ["u1"]));
  });
});

describe("missingRequirements", () => {
  const needsA = defineWrapper<{ a: unknown }>(["a"], (next) => next);
  const needsAB = defineWrapper<{ a: unknown; b: unknown }>(
    ["a", "b"],
    (next) => next,
  );

  it("reports nothing for wrappers without requirements", () => {
    expect(missingRequirements([(next) => next], {})).toEqual([]);
  });

  it("reports each absent key once", () => {
    expect(missingRequirements([needsA, needsAB], {})).toEqual(["a", "b"]);
    expect(missingRequirements([needsA, needsAB], { a: 1 })).toEqual(["b"]);
  });

  it("accepts any defined value, including an explicit false", () => {
    expect(missingRequirements([needsAB], { a: false, b: 0 })).toEqual([]);
  });
});

describe("memoryCache", () => {
  it("returns what was set within the window", () => {
    const cache = memoryCache();
    cache.set("k", { value: 1 }, 1000);
    expect(cache.get("k")).toEqual({ value: 1 });
  });

  it("misses on unknown keys", () => {
    expect(memoryCache().get("k")).toBeUndefined();
  });

  it("drops an entry once its window has passed", async () => {
    const cache = memoryCache();
    cache.set("k", { value: 1 }, 10);
    await new Promise((resolve) => {
      setTimeout(resolve, 20);
    });
    expect(cache.get("k")).toBeUndefined();
  });
});
