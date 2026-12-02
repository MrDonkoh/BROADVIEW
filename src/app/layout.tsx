import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "BROADVIEW — Lending Management Platform",
  description:
    "Multi-tenant lending management platform for microfinance and lending organisations in Ghana.",
  applicationName: "BROADVIEW",
  manifest: "/manifest.webmanifest",
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent",
    title: "BROADVIEW",
  },
  formatDetection: {
    telephone: false,
  },
  icons: {
    icon: [
      { url: "/icons/icon-192x192.svg", type: "image/svg+xml", sizes: "192x192" },
      { url: "/icons/icon-512x512.svg", type: "image/svg+xml", sizes: "512x512" },
    ],
    apple: [{ url: "/icons/icon-192x192.svg", sizes: "192x192" }],
  },
};

export const viewport: Viewport = {
  themeColor: "#F4F1EA",
  colorScheme: "light",
  width: "device-width",
  initialScale: 1,
  maximumScale: 5,
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />
        <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800;900&display=swap" rel="stylesheet" />
      </head>
      <body className="min-h-screen antialiased selection:bg-[#B8974B]/35" style={{ background: "var(--grims-bg)", color: "var(--grims-ink)" }}>
        {children}
      </body>
    </html>
  );
}
