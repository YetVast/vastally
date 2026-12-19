const path = require("path");

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  webpack(config, { isServer }) {
    if (!isServer) {
      // Workaround for @yetvast/auth@0.4.0 root barrel re-exporting server-only
      // modules (node:crypto, node:dns/promises). Server bundles continue using
      // the full @yetvast/auth and @yetvast/auth/server packages unmodified.
      config.resolve.alias["@yetvast/auth$"] = path.resolve(
        __dirname,
        "lib/auth/yetvast-auth-browser-shim.js",
      );
    }
    return config;
  },
};

module.exports = nextConfig;
