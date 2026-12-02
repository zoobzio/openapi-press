import { describe, expect, expectTypeOf, it } from "vitest";

import { defineSpec } from "../src/service";
import type { OpDescriptor } from "../src/types";
import { isOp } from "../src/util";
import type { paths } from "./fixture";

const { op } = defineSpec<paths>();

describe("defineSpec", () => {
  it("produces branded descriptors", () => {
    const users = op("get", "/users");
    expect(isOp(users)).toBe(true);
    expect(users.method).toBe("get");
    expect(users.path).toBe("/users");
  });

  it("preserves the literal method and path in the descriptor type", () => {
    expectTypeOf(op("get", "/users")).toEqualTypeOf<
      OpDescriptor<"get", "/users">
    >();
  });

  it("declares the body's media type on the descriptor", () => {
    const token = op("post", "/token", "application/x-www-form-urlencoded");
    expect(token.contentType).toBe("application/x-www-form-urlencoded");
    expectTypeOf(token).toEqualTypeOf<
      OpDescriptor<"post", "/token", "application/x-www-form-urlencoded">
    >();
  });

  it("constrains the media type to those the operation lists", () => {
    void (() => op("put", "/users/{user_id}/avatar", "application/json"));
    // @ts-expect-error — /token takes a URL-encoded form, not multipart
    void (() => op("post", "/token", "multipart/form-data"));
    // @ts-expect-error — the operation has no request body
    void (() => op("get", "/users", "application/json"));
  });

  it("constrains paths to those carrying the method", () => {
    // @ts-expect-error — /search declares no post operation
    void (() => op("post", "/search"));
    // @ts-expect-error — the path does not exist in the spec
    void (() => op("get", "/missing"));
  });
});
