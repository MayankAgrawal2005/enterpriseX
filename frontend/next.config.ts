import type { NextConfig } from 'next';

const backendUrl = process.env.BACKEND_API_URL || 'http://localhost:4000/api/v1';

const nextConfig: NextConfig = {
  transpilePackages: ['@enterprisex/shared'],
  async rewrites() {
    return [
      {
        source: '/api/v1/:path*',
        destination: `${backendUrl}/:path*`,
      },
    ];
  },
};

export default nextConfig;
