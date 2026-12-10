/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  // Produces a minimal standalone server bundle for Docker.
  output: 'standalone',
  // The shared package ships raw TypeScript; let Next transpile it.
  transpilePackages: ['@pdf-ai/shared'],
};

module.exports = nextConfig;
