import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'DocChat — Chat with your documents',
  description: 'Upload your documents and get grounded, cited answers.',
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <body className="font-sans">{children}</body>
    </html>
  );
}
