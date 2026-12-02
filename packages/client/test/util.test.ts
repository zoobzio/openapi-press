import { describe, expect, it } from "vitest";

import { isMultipart, serializeBody } from "../src/util";

const URLENCODED = "application/x-www-form-urlencoded";
const MULTIPART = "multipart/form-data";

describe("isMultipart", () => {
  it("matches multipart/form-data, parameters and case aside", () => {
    expect(isMultipart(MULTIPART)).toBe(true);
    expect(isMultipart("Multipart/Form-Data; boundary=x")).toBe(true);
    expect(isMultipart(URLENCODED)).toBe(false);
  });
});

describe("serializeBody", () => {
  describe("as a URL-encoded form", () => {
    const encode = (body: unknown): string =>
      String(serializeBody(body, URLENCODED));

    it("encodes fields, escaping names and values", () => {
      expect(encode({ q: "a b&c", "x y": 1, ok: true })).toBe(
        "q=a+b%26c&x+y=1&ok=true",
      );
    });

    it("repeats the name for each item of an array", () => {
      expect(encode({ tag: ["a", "b"] })).toBe("tag=a&tag=b");
    });

    it("leaves out absent values", () => {
      expect(encode({ a: undefined, b: null, c: [null, "x"], d: "" })).toBe(
        "c=x&d=",
      );
    });

    it("writes dates as ISO 8601 and nested objects as JSON", () => {
      const params = serializeBody(
        { at: new Date(0), filter: { role: "admin" } },
        URLENCODED,
      ) as URLSearchParams;
      expect(params.get("at")).toBe("1970-01-01T00:00:00.000Z");
      expect(params.get("filter")).toBe('{"role":"admin"}');
    });

    it("passes through a body that is already encoded", () => {
      const params = new URLSearchParams({ a: "1" });
      expect(serializeBody(params, URLENCODED)).toBe(params);
      expect(serializeBody("a=1", URLENCODED)).toBe("a=1");
    });
  });

  describe("as multipart form data", () => {
    it("appends blobs as file parts and everything else as text", () => {
      const file = new File(["bytes"], "a.txt", { type: "text/plain" });
      const form = serializeBody(
        { file, count: 2, tags: ["a", "b"], skip: undefined },
        MULTIPART,
      ) as FormData;
      expect(form).toBeInstanceOf(FormData);
      expect((form.get("file") as File).name).toBe("a.txt");
      expect(form.get("count")).toBe("2");
      expect(form.getAll("tags")).toEqual(["a", "b"]);
      expect(form.has("skip")).toBe(false);
    });

    it("passes through FormData the caller built", () => {
      const form = new FormData();
      expect(serializeBody(form, MULTIPART)).toBe(form);
    });
  });

  it("encodes JSON media types as JSON", () => {
    expect(serializeBody({ a: 1 }, "application/json")).toBe('{"a":1}');
    expect(serializeBody({ a: 1 }, "application/merge-patch+json")).toBe(
      '{"a":1}',
    );
    expect(serializeBody("text", "application/json; charset=utf-8")).toBe(
      '"text"',
    );
  });

  it("sends any other media type as given", () => {
    const blob = new Blob(["bytes"]);
    expect(serializeBody(blob, "application/octet-stream")).toBe(blob);
    expect(serializeBody("plain", "text/plain")).toBe("plain");
  });
});
