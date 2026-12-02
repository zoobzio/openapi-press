import { describe, expect, expectTypeOf, it } from "vitest";

import { defineCall, defineWrapper } from "../src/service";
import type { Call, Wrapper } from "../src/types";
import { META, trace } from "./fixture";

describe("defineCall", () => {
  it("invokes the handler with the caller's args", async () => {
    const call = defineCall(async (a: number, b: number) => a + b, META);
    await expect(call(2, 3)).resolves.toBe(5);
  });

  it("carries the meta", () => {
    const call = defineCall(async () => "ok", META);
    expect(call.meta).toEqual({ method: "get", path: "/users/{user_id}" });
  });

  it("preserves the handler signature in the call type", () => {
    const call = defineCall(async (id: string) => ({ id }), META);
    expectTypeOf(call).toEqualTypeOf<Call<[id: string], { id: string }>>();
    expectTypeOf(call.with()).toEqualTypeOf<typeof call>();
  });

  it("derives a new call from .with, leaving the original untouched", async () => {
    const log: string[] = [];
    const plain = defineCall(async () => "ok", META);
    const traced = plain.with(trace("a", log));
    await plain();
    expect(log).toEqual([]);
    await traced();
    expect(log).toEqual([">a", "<a"]);
    expect(traced.meta).toEqual(META);
  });

  it("applies listed wrappers outside-in", async () => {
    const log: string[] = [];
    const call = defineCall(async () => "ok", META).with(
      trace("a", log),
      trace("b", log),
    );
    await call();
    expect(log).toEqual([">a", ">b", "<b", "<a"]);
  });

  it("places a later .with outside an earlier one", async () => {
    const log: string[] = [];
    const call = defineCall(async () => "ok", META)
      .with(trace("a", log))
      .with(trace("b", log));
    await call();
    expect(log).toEqual([">b", ">a", "<a", "<b"]);
  });
});

describe("defineWrapper", () => {
  interface Recorder {
    record(entry: string): void;
  }
  const withRecord = defineWrapper<{ recorder: Recorder }>(
    ["recorder"],
    (next, meta, ctx) =>
      async (...args) => {
        ctx.recorder.record(`${meta.method} ${meta.path}`);
        return next(...args);
      },
  );

  it("tags the wrapper with the keys it requires", () => {
    expect(withRecord.requires).toEqual(["recorder"]);
    expectTypeOf(withRecord).toEqualTypeOf<Wrapper<{ recorder: Recorder }>>();
  });

  it("hands the wrapper the context the call was bound with", async () => {
    const entries: string[] = [];
    const recorder: Recorder = { record: (entry) => entries.push(entry) };
    const call = defineCall(async () => "ok", META, { recorder }).with(
      withRecord as never,
    );
    await expect(call()).resolves.toBe("ok");
    expect(entries).toEqual(["get /users/{user_id}"]);
  });

  it("keeps the context across chained .with", async () => {
    const entries: string[] = [];
    const recorder: Recorder = { record: (entry) => entries.push(entry) };
    const call = defineCall(async () => "ok", META, { recorder })
      .with(trace("a", []))
      .with(withRecord as never);
    await call();
    expect(entries).toHaveLength(1);
  });

  it("refuses to apply when the context lacks a required key", () => {
    const call = defineCall(async () => "ok", META);
    expect(() => call.with(withRecord as never)).toThrow(
      'openapi-press: GET /users/{user_id} requires "recorder" in the client config.',
    );
  });

  it("leaves the definition it was given untagged", () => {
    const bare: Wrapper<{ recorder: Recorder }> = (next) => next;
    const tagged = defineWrapper(["recorder"], bare);
    expect(bare.requires).toBeUndefined();
    expect(tagged.requires).toEqual(["recorder"]);
  });
});
