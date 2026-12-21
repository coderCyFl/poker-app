import type { NextConfig } from "next";

const isPages = process.env.GITHUB_PAGES === "true";

const nextConfig: NextConfig = {
  env: { NEXT_PUBLIC_BASE_PATH: isPages ? "/poker-app" : "" },
  output: "export",
  images: { unoptimized: true },
  trailingSlash: true,
  basePath: isPages ? "/poker-app" : "",
};

export default nextConfig;
