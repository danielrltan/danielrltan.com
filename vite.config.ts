import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

type Req = { url?: string };
type Res = { statusCode: number; setHeader(k: string, v: string): void; end(): void };
const adminRoutes = (req: Req, res: Res, next: () => void) => {
  const [path, query] = (req.url ?? "/").split("?");
  if (path === "/stats" || path === "/stats/" || path === "/stats.html") {
    res.statusCode = 308;
    res.setHeader("Location", "/admin" + (query ? "?" + query : ""));
    return res.end();
  }
  if (path === "/admin" || path.startsWith("/admin/")) req.url = "/admin.html" + (query ? "?" + query : "");
  next();
};

export default defineConfig({
  plugins: [
    react(),
    {
      name: "admin-routes",
      configureServer: (s) => void s.middlewares.use(adminRoutes as never),
      configurePreviewServer: (s) => void s.middlewares.use(adminRoutes as never),
    },
  ],
  server: {
    port: 5173,
    headers: { "Document-Policy": "js-profiling" },
  },
  preview: {
    headers: { "Document-Policy": "js-profiling" },
  },
  build: {
    chunkSizeWarningLimit: 1500,
    sourcemap: "hidden",
    rollupOptions: {
      input: { main: "index.html", admin: "admin.html" },
      output: {
        manualChunks: (id) => {
          if (id.includes("preload-helper")) return "react-vendor";
          if (!id.includes("node_modules")) return undefined;
          if (id.includes("@react-three/drei")) return "drei";
          if (id.includes("gsap")) return "gsap";
          if (id.includes("@react-three") || id.includes("three-stdlib")) return "r3f";
          if (id.includes("/three/examples/")) return undefined;
          if (id.includes("/three/")) return "three";
          if (id.includes("lucide-react")) return "icons";
          if (
            id.includes("/react/") ||
            id.includes("/react-dom/") ||
            id.includes("/scheduler/")
          )
            return "react-vendor";
          return undefined;
        },
      },
    },
  },
});
