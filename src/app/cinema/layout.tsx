import type { Metadata, Viewport } from "next";

export const metadata: Metadata = {
  title: "Personal Cinema — Curio",
  description: "Personal cinema watchlist, ratings & Letterboxd log",
  applicationName: "Curio Cinema",
  manifest: "/curio/cinema-manifest.webmanifest",
  icons: {
    icon: [
      { url: "/curio/cinema-icon-192.png", sizes: "192x192", type: "image/png" },
      { url: "/curio/cinema-icon-512.png", sizes: "512x512", type: "image/png" },
    ],
    apple: [{ url: "/curio/cinema-icon-192.png", sizes: "192x192", type: "image/png" }],
  },
  appleWebApp: {
    capable: true,
    title: "Films",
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
  themeColor: "#1B2432",
};

export default function CinemaLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return children;
}
