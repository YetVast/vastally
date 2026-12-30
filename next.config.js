/** The bureau that existed before addresses had the name of a bureau in them. */
const FIRST_UNIT = "vastalliance";

const SECURITY_HEADERS = {
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "SAMEORIGIN",
  // Addresses of shared profiles hold a secret, so other sites never see where somebody came from.
  "Referrer-Policy": "same-origin",
  "Permissions-Policy": "camera=(), geolocation=(), microphone=(), payment=(), usb=()",
  ...(process.env.NODE_ENV === "production"
    ? { "Strict-Transport-Security": "max-age=63072000" }
    : {}),
};

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  // Otherwise the development server writes instructions for coding assistants into the project.
  agentRules: false,
  experimental: { agentUpgrade: false },
  poweredByHeader: false,
  // These read files of their own package, which would be missing from a bundle.
  serverExternalPackages: ["pdfjs-dist", "tesseract.js"],
  outputFileTracingIncludes: {
    // What reading the text of a picture or PDF loads while it runs.
    "/api/units/*/profiles/{single-file,bulk-import}/**": [
      "public/ocr/*",
      "node_modules/pdfjs-dist/legacy/build/pdf.worker.mjs",
      "node_modules/tesseract.js/src/**/*.js",
      "node_modules/tesseract.js-core/{tesseract-core,tesseract-core-simd,tesseract-core-relaxedsimd}.{js,wasm}",
      "node_modules/{bmp-js,is-url,regenerator-runtime,wasm-feature-detect,zlibjs}/**/*.{js,cjs,json}",
    ],
  },
  // Local test data never belongs in the server code. A pattern also matches in the middle of a
  // name: `data/**` would drop the package gcp-metadata, and every page would fail once deployed.
  outputFileTracingExcludes: { "/**": ["data/{private-documents,test-db}/**"] },
  turbopack: {
    resolveAlias: {
      // The entry of @yetvast/auth 0.4.0 also loads modules that only exist on a server.
      "@yetvast/auth": { browser: "./lib/auth/yetvast-auth-browser-shim.js" },
    },
  },
  headers: async () => [
    {
      source: "/:path*",
      headers: Object.entries(SECURITY_HEADERS).map(([key, value]) => ({ key, value })),
    },
    {
      // The pictures of profiles without a photo are on nearly every page.
      source: "/images/defaults/:file",
      headers: [{ key: "Cache-Control", value: "public, max-age=604800" }],
    },
  ],
  // Bookmarks from before every bureau had its own address.
  redirects: async () =>
    [
      ["/:page(addprofile|matches|profile|settings)", `/${FIRST_UNIT}/:page`],
      ["/editBioData/:id", `/${FIRST_UNIT}/editBioData/:id`],
      ["/:unit/:page(biodata|onboarding)", "/:unit/addprofile"],
      // The public list of profiles is gone; its address leads to the bureau itself.
      ["/feed", `/${FIRST_UNIT}`],
      ["/:unit/feed", "/:unit"],
    ].map(([source, destination]) => ({ source, destination, permanent: false })),
  // Addresses of pictures that are stored in the data of the first bureau.
  rewrites: async () =>
    [
      "/config/image",
      "/github-content",
      "/profiles/:profileId/share-photo/:fileId",
    ].map((path) => ({
      source: `/api${path}`,
      destination: `/api/units/${FIRST_UNIT}${path}`,
    })),
};

module.exports = nextConfig;
