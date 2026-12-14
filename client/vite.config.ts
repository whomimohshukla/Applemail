import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  build: {
    rollupOptions: {
      output: {
        // React/ReactDOM change rarely; splitting them into their own chunk
        // lets browsers keep the ~200KB vendor file cached across deploys
        // that only touch app code.
        manualChunks: {
          vendor: ["react", "react-dom"]
        }
      }
    }
  },
  server: {
    proxy: {
      "/api": "http://localhost:4000"
    }
  }
});
