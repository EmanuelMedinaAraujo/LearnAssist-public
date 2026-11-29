import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import basicSsl from "@vitejs/plugin-basic-ssl";

const https = process.env.HTTPS === "1";

export default defineConfig({
  plugins: [react(), ...(https ? [basicSsl()] : [])],
  server: {
    host: true,
    proxy: { "/api": { target: "http://localhost:8787", changeOrigin: true, ws: true }, "/pdfjs": "http://localhost:8787" },
  },
});
