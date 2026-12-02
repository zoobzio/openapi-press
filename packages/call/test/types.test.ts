import { describe, expect, expectTypeOf, it } from "vitest";

import { defineCall } from "../src/service";
import type {
  AnyWrapper,
  CacheRequirement,
  Call,
  CallKey,
  CallMeta,
  Handler,
  ReauthRequirement,
  RequirementOf,
  Requirements,
  Wrapper,
} from "../src/types";
import { memoryCache } from "../src/util";
import { withCache, withReauth, withRetry } from "../src/wrapper";

describe("Handler", () => {
  it("is a variadic async function over its argument tuple", () => {
    expectTypeOf<Handler<[string, number], boolean>>().toEqualTypeOf<
      (...args: [string, number]) => Promise<boolean>
    >();
  });
});

describe("Wrapper", () => {
  it("preserves the handler signature it transforms", () => {
    const identity: Wrapper = (next) => next;
    const wrapped = identity<[string], number>(
      async (s) => s.length,
      { method: "get", path: "/" },
      {},
    );
    expectTypeOf(wrapped).toEqualTypeOf<Handler<[string], number>>();
  });
});

describe("Wrapper requirements", () => {
  it("lets a wrapper that needs less stand in for one that needs more", () => {
    expectTypeOf<Wrapper>().toMatchTypeOf<Wrapper<CacheRequirement>>();
    expectTypeOf<Wrapper<CacheRequirement>>().not.toMatchTypeOf<Wrapper>();
    expectTypeOf<Wrapper<CacheRequirement>>().toMatchTypeOf<AnyWrapper>();
  });

  it("reads a wrapper's requirement back off its type", () => {
    expectTypeOf<RequirementOf<Wrapper>>().toEqualTypeOf<object>();
    expectTypeOf<
      RequirementOf<Wrapper<CacheRequirement>>
    >().toEqualTypeOf<CacheRequirement>();
  });

  it("intersects the requirements of a wrapper list", () => {
    expectTypeOf<Requirements<[Wrapper, Wrapper]>>().toEqualTypeOf<object>();
    expectTypeOf<
      Requirements<
        [Wrapper<CacheRequirement>, Wrapper, Wrapper<ReauthRequirement>]
      >
    >().toEqualTypeOf<object & CacheRequirement & ReauthRequirement>();
  });

  it("makes the shipped wrappers require only what they are not given", () => {
    expectTypeOf(withRetry()).toEqualTypeOf<Wrapper>();
    expectTypeOf(withCache(1000)).toEqualTypeOf<Wrapper<CacheRequirement>>();
    expectTypeOf(
      withCache(1000, { store: memoryCache() }),
    ).toEqualTypeOf<Wrapper>();
    expectTypeOf(withReauth()).toEqualTypeOf<Wrapper<ReauthRequirement>>();
    expectTypeOf(withReauth(() => {})).toEqualTypeOf<Wrapper>();
  });

  it("keeps wrappers with requirements off a bound call's .with", () => {
    const call = defineCall(async () => "ok", { method: "get", path: "/" });
    // @ts-expect-error -- the call cannot vouch for a config it never saw
    expect(() => call.with(withCache(1000))).toThrow();
  });
});

describe("Call", () => {
  it("is callable with the handler's args and returns its result", () => {
    expectTypeOf<
      Parameters<Call<[user_id: string], { id: string }>>
    >().toEqualTypeOf<[user_id: string]>();
    expectTypeOf<
      ReturnType<Call<[user_id: string], { id: string }>>
    >().toEqualTypeOf<Promise<{ id: string }>>();
  });

  it("carries readonly meta and a wrapper-composing .with", () => {
    expectTypeOf<Call<[], void>["meta"]>().toEqualTypeOf<CallMeta>();
    expectTypeOf<Call<[], void>["with"]>().parameters.toEqualTypeOf<
      Wrapper[]
    >();
    expectTypeOf<Call<[], void>["with"]>().returns.toEqualTypeOf<
      Call<[], void>
    >();
  });

  it("is what defineCall produces from a handler and its meta", () => {
    const call = defineCall(async (n: number) => n + 1, {
      method: "get",
      path: "/",
    });
    expectTypeOf(call).toEqualTypeOf<Call<[n: number], number>>();
  });
});

describe("CallKey", () => {
  it("derives a string identity from meta and args", () => {
    expectTypeOf<CallKey>().toEqualTypeOf<
      (meta: CallMeta, args: unknown[]) => string
    >();
  });
});
