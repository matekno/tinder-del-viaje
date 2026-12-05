import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",
  // react-leaflet 5 se rompe con el doble montaje de StrictMode de React 19 (solo pasa en desarrollo).
  reactStrictMode: false,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
