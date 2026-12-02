import { readdir, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { defineBuildConfig } from "obuild/config";

export default defineBuildConfig({
  entries: [
    {
      type: "bundle",
      input: [
        "./src/module.ts",
        "./src/config.ts",
        "./src/constant.ts",
        "./src/types.ts",
        "./src/util.ts",
      ],
      outDir: ".dist",
      rolldown: {
        external: [
          "@nuxt/schema",
          "nuxt",
          "@openapi-press/nuxt/constant",
          "@openapi-press/nuxt/types",
          "@openapi-press/nuxt/util",
        ],
      },
    },
    // The runtime is shipped unbundled: Nuxt resolves these files by path and
    // compiles them in the app, where the #imports virtual exists.
    {
      type: "transform",
      input: "./src/runtime",
      outDir: ".dist/runtime",
      // The proxy is a Nitro handler loaded by path; nothing imports its types.
      dts: (file) => !file.endsWith("server/proxy.ts"),
    },
  ],
  hooks: {
    // Nuxt resolves the runtime's types by extensionless path, which finds
    // `.d.ts` but not `.d.mts`. Emit a `.d.ts` re-export beside each one.
    end: async (ctx) => {
      const dir = join(ctx.pkgDir, ".dist/runtime");
      const files = await readdir(dir, { recursive: true });
      for (const file of files) {
        if (!file.endsWith(".d.mts")) continue;
        const stem = file.slice(0, -".d.mts".length);
        const name = stem.split("/").pop();
        await writeFile(
          join(dir, `${stem}.d.ts`),
          `export * from "./${name}.mjs";\n`,
        );
      }
    },
  },
});
