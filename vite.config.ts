import { defineConfig } from "vite";

// Plain web app — no framework, no extension manifest. Vite serves the
// eval grid (index.html) in dev and statically serves public/fixtures so
// the grid can `fetch()` each test case at runtime.
//
// `base: "./"` emits relative asset URLs so the build works unchanged
// under a GitHub Pages project subpath (https://user.github.io/<repo>/).
export default defineConfig({
  base: "./",
  server: { open: true },
});
