/** @type {import('next').NextConfig} */
const nextConfig = {
  // Pronóstico se reemplazó por Meta del mes; los enlaces guardados siguen funcionando.
  async redirects() {
    return [{ source: "/pronostico", destination: "/meta", permanent: false }];
  },
};

export default nextConfig;
