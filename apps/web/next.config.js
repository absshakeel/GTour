/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  // Next 16 blocks its dev runtime (HMR + hydration) for origins other than the
  // one the server bound to. The automated tests and the e2e suite talk to the
  // server over 127.0.0.1, so it has to be allow-listed explicitly.
  allowedDevOrigins: ['127.0.0.1', 'localhost'],
  transpilePackages: ['@gtour/ui', '@gtour/utils'],
  images: {
    // Photography is supplied by the API/user content, so remote hosts are
    // allow-listed here rather than hard-coding asset URLs at build time.
    remotePatterns: [{ protocol: 'https', hostname: '**' }],
  },
  env: {
    NEXT_PUBLIC_API_URL: process.env.NEXT_PUBLIC_API_URL || 'http://localhost:5051/api/v1',
    NEXT_PUBLIC_ADMIN_URL: process.env.NEXT_PUBLIC_ADMIN_URL || 'http://localhost:3001',
  },
};

module.exports = nextConfig;
