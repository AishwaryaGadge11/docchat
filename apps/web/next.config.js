/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  // The shared package ships raw TypeScript; let Next transpile it.
  transpilePackages: ['@pdf-ai/shared'],
};

module.exports = nextConfig;
