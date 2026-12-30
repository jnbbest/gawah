import type { NextConfig } from "next";

const config: NextConfig = {
  poweredByHeader: false,
  serverExternalPackages: ["@react-pdf/renderer", "@electric-sql/pglite", "@node-rs/argon2", "pg"],
  // PGlite is only used on a developer's computer, never on the live site.
  outputFileTracingExcludes: { "/*": ["./node_modules/@electric-sql/**", "./.data/**"] },
  outputFileTracingIncludes: { "/download/[format]": ["./assets/fonts/*.ttf"] },
  // Browsers sometimes ask for this address before they have read which icon the page uses.
  async rewrites() {
    return [{ source: "/favicon.ico", destination: "/icon.svg" }];
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "Content-Security-Policy", value: "frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "same-origin" },
        ],
      },
    ];
  },
};

export default config;
