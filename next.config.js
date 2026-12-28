const path = require("path");

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  // These read files of their own package, which would be missing from a bundle.
  serverExternalPackages: ["pdfjs-dist", "tesseract.js"],
  outputFileTracingIncludes: {
    // What reading the text of a picture or PDF loads while it runs.
    "/api/units/*/profiles/**": [
      "lib/document-processing/ocr-data/*",
      "node_modules/pdfjs-dist/legacy/build/pdf.worker.mjs",
      "node_modules/tesseract.js/src/**/*.js",
      "node_modules/tesseract.js-core/tesseract-core*-lstm.{js,wasm}",
      "node_modules/{bmp-js,is-url,regenerator-runtime,wasm-feature-detect,zlibjs}/**/*.{js,json}",
    ],
  },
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
