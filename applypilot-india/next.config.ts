import type { NextConfig } from "next";

const config: NextConfig = {
  reactStrictMode: true,

  // Force these CJS/native deps to stay external on the server — Next's bundler
  // otherwise chokes on pdf-parse's test fixture and mammoth's lib resolution.
  serverExternalPackages: [
    "pdf-parse",
    "mammoth",
    "@prisma/client",
    "ollama",
  ],

  // Increase timeout for static page generation
  staticPageGenerationTimeout: 300, // 5 minutes

  experimental: {
    // Allow large multipart uploads (resumes up to MAX_RESUME_MB).
    serverActions: {
      bodySizeLimit: "10mb",
  
    },
  },

  eslint: {
    // Next runs ESLint during build; keep it in CI but don't block local dev.
    ignoreDuringBuilds: false,
  },
  
  typescript: {
    ignoreBuildErrors: false,
  },
};

export default config;