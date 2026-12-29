import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'Groupe Poncelet — Cibles d\'acquisition',
  description: 'Notation de cibles PME selon des critères pondérés, avec complétude.',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="fr">
      <body>{children}</body>
    </html>
  );
}
