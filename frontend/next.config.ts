import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  transpilePackages: ['@enterprisex/shared'],
  async headers() {
    return [
      {
        source: '/pay/:path*',
        headers: [
          {
            key: 'Content-Security-Policy',
            value: [
              "default-src 'self'",
              "base-uri 'self'",
              "object-src 'none'",
              "frame-ancestors 'none'",
              "form-action 'self' https://api.razorpay.com",
              "script-src 'self' 'unsafe-inline' https://checkout.razorpay.com",
              "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
              "font-src 'self' https://fonts.gstatic.com data:",
              "img-src 'self' data: https://*.razorpay.com",
              "connect-src 'self' https://api.razorpay.com https://checkout.razorpay.com",
              "frame-src https://api.razorpay.com https://checkout.razorpay.com",
            ].join('; '),
          },
        ],
      },
    ];
  },
};

export default nextConfig;
