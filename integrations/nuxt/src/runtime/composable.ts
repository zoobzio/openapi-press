/**
 * `usePress(name, config?)` builds a registered client on demand: the
 * environment config — host or proxy prefix, forwarded credentials — layered
 * under whatever wiring the caller supplies (logger, hooks, mapError,
 * anything from `ClientConfig`). Every call builds fresh; builds are cheap.
 * An app that wants to share a wired client wraps this in its own
 * composable:
 *
 *     const useApi = () => usePress("api", { logger });
 *
 * When the registered Press requires something of its config — whatever its
 * SDK's wrappers declared — the config argument must supply it, with one
 * exception: the environment config provides `cache`, scoped per request on
 * the server and per app in the browser, so a Press requiring a cache works
 * with no wiring. The caller may still pass its own store, or `false`.
 * Everything else — a refresh callback, a custom requirement — stays the
 * app's to supply, and is mandatory.
 */

import type { ClientConfig } from "openapi-press";

import { clients } from "#build/openapi-press.mjs";
import type { PressClients, PressConfigs } from "#build/types/openapi-press";

import { mergeConfig, resolveConfig } from "./util";

/** The requirement keys the environment config supplies. */
type Wired = "cache";

/** `Config` with the wired keys made optional. */
type Unwired<Config> = Omit<Config, Wired> &
  Partial<Pick<Config, Extract<keyof Config, Wired>>>;

/** The config argument as a tuple: omittable unless a key is still required. */
type ArgOf<Config> =
  Record<never, never> extends Config ? [config?: Config] : [config: Config];

/**
 * The config argument for the client registered under `K`, as a tuple: the
 * registered Press's own parameters, less what the environment supplies. A
 * Press that requires nothing wired is passed through untouched.
 */
export type PressConfigArgs<K> = K extends keyof PressConfigs
  ? PressConfigs[K] extends infer Args extends unknown[]
    ? Wired extends keyof NonNullable<Args[0]>
      ? ArgOf<Unwired<NonNullable<Args[0]>>>
      : Args
    : never
  : [config?: ClientConfig];

/** The client registered under `name`, built with caller wiring. */
export const usePress = <K extends keyof PressClients & string>(
  name: K,
  ...args: PressConfigArgs<K>
): PressClients[K] => {
  const config = (args[0] ?? {}) as ClientConfig;
  const cfg = resolveConfig(name);
  const merged = mergeConfig(cfg, config);
  return clients[name](merged);
};
