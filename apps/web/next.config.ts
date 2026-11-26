import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // On Windows without elevated symlink privileges, Next.js standalone trace copying
  // fails with EPERM on pnpm symlinks; Linux/Docker builds always produce standalone output.
  output: process.platform === "win32" && !process.env.NEXT_STANDALONE ? undefined : "standalone",
  cacheComponents: true,
  partialPrefetching: true,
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
