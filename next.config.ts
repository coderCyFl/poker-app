import type { NextConfig } from "next";

const isPages = process.env.GITHUB_PAGES === "true";

const demo = process.env.NEXT_PUBLIC_CRYSTAL_LOCAL === "1";
if (isPages && demo)
  throw Error("Local wallet demos cannot be exported for Pages");
const api = process.env.NEXT_PUBLIC_CRYSTAL_API;
const webKey = process.env.NEXT_PUBLIC_CRYSTAL_FIREBASE_KEY;
const enabled = process.env.PK_WALLET_ENABLED;
if (isPages && enabled && !["true", "false"].includes(enabled))
  throw Error("PK_WALLET_ENABLED must be true or false");
if (enabled === "true" || api || webKey) {
  if (!api || !URL.canParse(api) || !webKey || !/^AIza[\w-]{35}$/.test(webKey))
    throw Error(
      "Supply a public HTTPS Crystal API URL and Firebase web API key together",
    );
  const url = new URL(api);
  if (
    url.protocol !== "https:" ||
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    url.origin + url.pathname.replace(/\/$/, "") !== api ||
    /^(localhost|127\..*|\[::1\])$/.test(url.hostname) ||
    demo
  )
    throw Error(
      "Use a public HTTPS wallet endpoint without credentials, query, fragment or trailing slash",
    );
}
const nextConfig: NextConfig = {
  env: {
    NEXT_PUBLIC_BASE_PATH: isPages ? "/poker-app" : "",
    NEXT_PUBLIC_CRYSTAL_LOCAL: demo ? "1" : "0",
    NEXT_PUBLIC_CRYSTAL_API: demo ? "http://127.0.0.1:8787" : api ?? "",
    NEXT_PUBLIC_CRYSTAL_FIREBASE_KEY: demo ? "demo-key" : webKey ?? "",
    NEXT_PUBLIC_CRYSTAL_AUTH_BASE: demo ? "http://127.0.0.1:9099/" : "https://",
  },
  output: "export",
  images: { unoptimized: true },
  trailingSlash: true,
  basePath: isPages ? "/poker-app" : "",
};

export default nextConfig;
