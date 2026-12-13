import { defineConfig } from "@spicemod/creator"
import { version } from "./package.json"

export default defineConfig({
  name: "Spicy Card",
  template: "extension",
  entry: "./src/main.ts",
  esbuildOptions: {
    define: {
      // Lets a running copy compare its version with another copy's (src/utils/Instance.ts).
      __SPICY_CARD_VERSION__: JSON.stringify(version),
    },
  },
})
