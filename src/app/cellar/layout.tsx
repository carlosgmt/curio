import type { Metadata, Viewport } from "next";

export const metadata: Metadata = {
  title: "Wine Cellar — Curio",
  description: "Personal wine cellar, aging horizons & bottle log",
  applicationName: "Wine Cellar",
  manifest: "/curio/cellar-manifest.webmanifest",
  icons: {
    icon: [
      { url: "/curio/cellar-icon-192.png", sizes: "192x192", type: "image/png" },
      { url: "/curio/cellar-icon-512.png", sizes: "512x512", type: "image/png" },
    ],
    apple: [{ url: "/curio/cellar-icon-192.png", sizes: "192x192", type: "image/png" }],
  },
  appleWebApp: {
    capable: true,
    title: "Cellar",
    statusBarStyle: "black-translucent",
  },
  other: {
    "mobile-web-app-capable": "yes",
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#4A1722",
};

export default function CellarLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return children;
}
