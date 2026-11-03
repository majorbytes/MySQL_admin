import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  // Self-contained server bundle for the Docker image
  output: 'standalone',
  // mysql2 must stay a plain Node require (native-ish deps, dynamic requires)
  serverExternalPackages: ['mysql2'],
  experimental: {
    // Row editing sends whole field values (long TEXT/JSON) through Server Actions; default limit is 1 MB
    serverActions: { bodySizeLimit: '16mb' },
  },
  turbopack: {
    rules: {
      '*.css': {
        loaders: ['@tailwindcss/turbopack'],
        as: '*.css',
      },
    },
  },
};

export default nextConfig;
