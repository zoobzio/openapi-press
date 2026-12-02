/**
 * `defineCall` turns a bare handler into an instrumented {@link Call}. The
 * `.with` combinator composes wrappers by rebuilding the call around the
 * wrapped handler, so instrumentation is immutable and chainable: each
 * `.with` derives a new call, never mutates one.
 */

import type { AnyWrapper, Call, CallMeta, Handler, Wrapper } from "./types";
import { missingRequirements } from "./util";

/**
 * Wraps a bare handler into a {@link Call}. `ctx` is the config the call is
 * bound with — every wrapper applied through `.with` receives it, and one
 * whose requirements it does not meet throws on application, before any
 * request is made.
 */
export const defineCall = <A extends unknown[], R>(
  handler: Handler<A, R>,
  meta: CallMeta,
  ctx: object = {},
): Call<A, R> => {
  const invoke: Handler<A, R> = (...args) => handler(...args);
  return Object.assign(invoke, {
    meta,
    // reduceRight applies the listed wrappers outside-in: with(a, b) builds
    // a(b(handler)). A later .with wraps the already-composed handler, so it
    // lands outside an earlier one.
    with: (...wrappers: AnyWrapper[]): Call<A, R> => {
      const missing = missingRequirements(wrappers, ctx);
      if (missing.length > 0) {
        throw new Error(
          `openapi-press: ${meta.method.toUpperCase()} ${meta.path} requires ${missing
            .map((key) => `"${key}"`)
            .join(", ")} in the client config.`,
        );
      }
      return defineCall(
        wrappers.reduceRight<Handler<A, R>>(
          (next, wrapper) => wrapper(next, meta, ctx as never),
          handler,
        ),
        meta,
        ctx,
      );
    },
  });
};

/**
 * Declares a wrapper that needs something from the client's config. `requires`
 * names the keys; `Req` types them. The requirement travels with the wrapper:
 * an SDK that applies it cannot be built — at compile time or at run time —
 * without a config that supplies those keys.
 *
 *     const withMetrics = defineWrapper<{ metrics: Recorder }>(
 *       ["metrics"],
 *       (next, meta, ctx) => async (...args) => {
 *         const start = performance.now();
 *         try {
 *           return await next(...args);
 *         } finally {
 *           ctx.metrics.record(meta, performance.now() - start);
 *         }
 *       },
 *     );
 */
export const defineWrapper = <Req extends object>(
  requires: readonly (keyof Req & string)[],
  wrapper: Wrapper<Req>,
): Wrapper<Req> => {
  const wrapped: Wrapper<Req> = (next, meta, ctx) => wrapper(next, meta, ctx);
  return Object.assign(wrapped, { requires });
};
