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
    ignorePatterns: ["node_modules/**", "**/node_modules/**"],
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
