/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  // These read files of their own package, which would be missing from a bundle.
  serverExternalPackages: ["pdfjs-dist", "tesseract.js"],
  outputFileTracingIncludes: {
    // What reading the text of a picture or PDF loads while it runs.
    "/api/units/*/profiles/{single-file,bulk-import}/**": [
      "lib/document-processing/ocr-data/*",
      "node_modules/pdfjs-dist/legacy/build/pdf.worker.mjs",
      "node_modules/tesseract.js/src/**/*.js",
      "node_modules/tesseract.js-core/tesseract-core*-lstm.{js,wasm}",
      "node_modules/{bmp-js,is-url,regenerator-runtime,wasm-feature-detect,zlibjs}/**/*.{js,json}",
    ],
  },
  // Local test data never belongs in the server code.
  outputFileTracingExcludes: { "/**": ["data/**"] },
  turbopack: {
    resolveAlias: {
      // The entry of @yetvast/auth 0.4.0 also loads modules that only exist on a server.
      "@yetvast/auth": { browser: "./lib/auth/yetvast-auth-browser-shim.js" },
    },
  },
};

module.exports = nextConfig;
