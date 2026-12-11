/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  allowedDevOrigins: ["172.20.10.4"],
  webpack: (config, { dev }) => {
    if (dev) {
      // Use in-memory cache during development to avoid Windows PackFileCacheStrategy ENOENT lock/rename conflicts
      config.cache = {
        type: 'memory',
      };
    }
    return config;
  },
};

export default nextConfig;
