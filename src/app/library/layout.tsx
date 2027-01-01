import type { Metadata, Viewport } from "next";

export const metadata: Metadata = {
  title: "Personal Library — Curio",
  description: "Personal library, reading shelves & book notes",
  applicationName: "Curio Library",
  manifest: "/curio/library-manifest.webmanifest",
  icons: {
    icon: [
      { url: "/curio/library-icon-192.png", sizes: "192x192", type: "image/png" },
      { url: "/curio/library-icon-512.png", sizes: "512x512", type: "image/png" },
    ],
    apple: [{ url: "/curio/library-icon-192.png", sizes: "192x192", type: "image/png" }],
  },
  appleWebApp: {
    capable: true,
    title: "Books",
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
  themeColor: "#1F3B2E",
};

export default function LibraryLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return children;
}
