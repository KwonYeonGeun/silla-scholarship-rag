import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  partialPrefetching: true,
  serverExternalPackages: ["@electric-sql/pglite"],
  outputFileTracingIncludes: {
    "/api/**": [
      "./data/raw-notices.json",
      "./data/silla-profile.json",
      "./data/silla-decade.jsonl",
      "./data/silla-decade.part1.jsonl",
      "./data/silla-decade.part2.jsonl",
      "./data/silla-decade.ready.json",
    ],
  },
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
