import type { Metadata, Viewport } from "next";

export const metadata: Metadata = {
  title: "Music Digest — Curio",
  description: "Personal listening profile, discovery picks & live concerts",
  applicationName: "Music Digest",
  manifest: "/curio/music-manifest.webmanifest",
  icons: {
    icon: [
      { url: "/curio/music-icon-192.png", sizes: "192x192", type: "image/png" },
      { url: "/curio/music-icon-512.png", sizes: "512x512", type: "image/png" },
    ],
    apple: [{ url: "/curio/music-icon-192.png", sizes: "192x192", type: "image/png" }],
  },
  appleWebApp: {
    capable: true,
    title: "Music",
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
  themeColor: "#1C1A19",
};

export default function MusicLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return children;
}
