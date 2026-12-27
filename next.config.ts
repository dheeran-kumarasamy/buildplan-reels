import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  outputFileTracingExcludes: {
    "/api/assemble-video": ["./.venv/**/*", "./.venv-mac/**/*"],
  },
};

export default nextConfig;
