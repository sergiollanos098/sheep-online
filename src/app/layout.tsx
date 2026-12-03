import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'Rebaño Disfrazado',
  description: 'Juego de cartas multijugador de ovejas disfrazadas, para jugar entre amigos.',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="es">
      <body className="font-sans text-stone-900 antialiased" suppressHydrationWarning>{children}</body>
    </html>
  );
}
