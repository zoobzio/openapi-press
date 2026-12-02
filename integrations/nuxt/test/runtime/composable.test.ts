import type { ClientConfig } from "openapi-press";
import { beforeEach, describe, expect, expectTypeOf, it, vi } from "vitest";

vi.mock("../../src/runtime/util", () => ({
  resolveConfig: vi.fn(() => ({ baseUrl: "/api/core" })),
  mergeConfig: vi.fn((base: ClientConfig, override: ClientConfig) => ({
    ...base,
    ...override,
  })),
}));

import { usePress } from "../../src/runtime/composable";
import type { PressConfigArgs } from "../../src/runtime/composable";
import { mergeConfig, resolveConfig } from "../../src/runtime/util";
import { clients } from "../stubs/build-openapi-press";

// The generated manifest declares the registered names; stand two in so the
// composable's `name` argument and return type resolve — one plain, one whose
// Press requires a cache, one whose Press also requires a refresh callback.
interface Store {
  read(): void;
}
declare module "#build/types/openapi-press" {
  interface PressClients {
    api: { list: () => void };
    cached: { list: () => void };
    guarded: { list: () => void };
  }
  interface PressConfigs {
    api: [config?: ClientConfig];
    cached: [config: ClientConfig & { cache: Store }];
    guarded: [config: ClientConfig & { cache: Store; refresh: () => void }];
  }
}

const built = { list: () => {} };

beforeEach(() => {
  for (const key of Object.keys(clients)) delete clients[key];
  vi.mocked(resolveConfig).mockClear();
  vi.mocked(mergeConfig).mockClear();
});

describe("usePress", () => {
  it("builds the named client from resolved config under caller wiring", () => {
    const factory = vi.fn(() => built);
    clients.api = factory;
    const config: ClientConfig = {
      logger: {
        debug: () => {},
        info: () => {},
        warn: () => {},
        error: () => {},
      },
    };

    const client = usePress("api", config);

    expect(resolveConfig).toHaveBeenCalledWith("api");
    expect(mergeConfig).toHaveBeenCalledWith({ baseUrl: "/api/core" }, config);
    expect(factory).toHaveBeenCalledWith({ baseUrl: "/api/core", ...config });
    expect(client).toBe(built);
  });

  it("defaults the caller config to an empty object", () => {
    clients.api = vi.fn(() => built);

    usePress("api");

    expect(mergeConfig).toHaveBeenCalledWith({ baseUrl: "/api/core" }, {});
  });

  it("keeps the config optional for a Press that requires nothing", () => {
    expectTypeOf<PressConfigArgs<"api">>().toEqualTypeOf<
      [config?: ClientConfig]
    >();
    expectTypeOf<PressConfigArgs<"unregistered">>().toEqualTypeOf<
      [config?: ClientConfig]
    >();
  });

  it("leaves the cache to the environment, so the config stays optional", () => {
    const factory = vi.fn(() => built);
    clients.cached = factory;
    const cache: Store = { read: () => {} };

    expectTypeOf<PressConfigArgs<"cached">>().toMatchTypeOf<
      [config?: ClientConfig & { cache?: Store }]
    >();
    usePress("cached");
    usePress("cached", {});
    usePress("cached", { cache });

    expect(factory).toHaveBeenLastCalledWith({ baseUrl: "/api/core", cache });
  });

  it("still demands what the environment cannot supply", () => {
    clients.guarded = vi.fn(() => built);
    const refresh = (): void => {};

    // @ts-expect-error -- the Press requires a refresh callback
    usePress("guarded");
    // @ts-expect-error -- the config must supply the refresh callback
    usePress("guarded", {});
    usePress("guarded", { refresh });

    expect(clients.guarded).toHaveBeenLastCalledWith({
      baseUrl: "/api/core",
      refresh,
    });
  });
});
