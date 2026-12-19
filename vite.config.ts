import { defineConfig } from "vite-plus";

export default defineConfig({
  lint: {
    ignorePatterns: ["node_modules/**", "**/node_modules/**"],
    options: {
      typeAware: false,
      typeCheck: false,
    },
  },
  fmt: {
    // Copied or tool-written files keep their own formatting: shadcn-nsh's copies, nsh.json
    // (release.sh rewrites it), the locked NSH skills and Artideck's files.
    ignorePatterns: [
      "node_modules/**",
      "**/node_modules/**",
      "apps/desktop/components/ui/**",
      "apps/desktop/lib/ui/**",
      "apps/desktop/nsh.json",
      ".agents/skills/**",
      ".artideck/**",
    ],
    singleQuote: false,
    semi: true,
    sortPackageJson: true,
  },
  test: {
    exclude: ["**/node_modules/**", "**/.git/**", "**/.workspace/**"],
  },
  staged: {
    "*.{js,ts,jsx,tsx,vue,svelte,json,jsonc,css,md}": "vp check --fix",
  },
});
