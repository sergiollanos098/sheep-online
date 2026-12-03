import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // Solo en desarrollo: permite abrir la app también desde 127.0.0.1 (útil para probar dos jugadores en una PC).
  allowedDevOrigins: ['127.0.0.1'],
};

export default nextConfig;
