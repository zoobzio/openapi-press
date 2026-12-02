/**
 * The runtime's config plumbing behind the composable: resolving a named
 * client's environment config, and layering caller wiring over it.
 */

import { KEY } from "@openapi-press/nuxt/constant";
import { memoryCache } from "openapi-press";
import type { CacheStore, ClientConfig } from "openapi-press";

import { useRequestEvent, useRequestHeaders, useRuntimeConfig } from "#imports";

/** The environment config: transport wiring plus the cache the module supplies. */
export type EnvironmentConfig = ClientConfig & { cache: CacheStore };

/** One store per named client for the life of the app, in the browser. */
const browserCaches = new Map<string, CacheStore>();

/** One store per named client per request, on the server. */
const requestCaches = new WeakMap<object, Map<string, CacheStore>>();

const cacheIn = (caches: Map<string, CacheStore>, name: string): CacheStore => {
  let cache = caches.get(name);
  if (cache === undefined) {
    cache = memoryCache();
    caches.set(name, cache);
  }
  return cache;
};

/**
 * The cache a named client gets in the current environment, for a Press whose
 * wrappers require one. Scoped so a result can only be served back to whoever
 * could have fetched it: the browser keeps one store per client for the life
 * of the app; the server keeps one per client per request, since requests act
 * for different users and their forwarded credentials are not part of a cache
 * key. Stores are per client name because keys are method + path + args,
 * which two different APIs can share.
 */
export const resolveCache = (name: string): CacheStore => {
  if (!import.meta.server) return cacheIn(browserCaches, name);
  const event = useRequestEvent();
  // No request to scope to: a store nothing else can reach is the safe one.
  if (event === undefined) return memoryCache();
  let caches = requestCaches.get(event);
  if (caches === undefined) {
    caches = new Map();
    requestCaches.set(event, caches);
  }
  return cacheIn(caches, name);
};

/** The config a named client resolves to in the current environment. */
export const resolveConfig = (name: string): EnvironmentConfig => {
  const runtime = useRuntimeConfig();
  const prefix = runtime.public[KEY]?.clients?.[name]?.prefix;
  if (prefix === undefined) {
    throw new Error(
      `openapi-press: no client named "${name}" — configure it under \`${KEY}.clients\` in nuxt.config.`,
    );
  }

  if (import.meta.server) {
    const host = runtime[KEY]?.clients?.[name]?.host;
    if (host === undefined) {
      throw new Error(
        `openapi-press: no upstream host for client "${name}" in server runtime config.`,
      );
    }
    // Forward the caller's credentials so SSR requests act as the user.
    const incoming = useRequestHeaders(["cookie", "authorization"]);
    const headers: Record<string, string> = {};
    for (const [key, value] of Object.entries(incoming)) {
      if (value !== undefined) headers[key] = value;
    }
    return { baseUrl: host, headers, cache: resolveCache(name) };
  }

  return { baseUrl: prefix, cache: resolveCache(name) };
};

/**
 * Layers caller wiring over the environment config. The caller wins on
 * conflict, except headers, which merge — the environment's forwarded
 * credentials survive a caller supplying its own headers.
 */
export const mergeConfig = (
  base: ClientConfig,
  override: ClientConfig,
): ClientConfig => {
  const merged: ClientConfig = { ...base, ...override };
  if (base.headers !== undefined && override.headers !== undefined) {
    const headers = new Headers(base.headers);
    new Headers(override.headers).forEach((value, key) => {
      headers.set(key, value);
    });
    merged.headers = headers;
  }
  return merged;
};
