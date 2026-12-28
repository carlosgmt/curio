import type { Metadata, Viewport } from "next";

export const metadata: Metadata = {
  title: "M said — Voice Quote",
  description: "One-tap voice quote capture for Matilda",
  applicationName: "M said",
  manifest: "/curio/m-said-manifest.webmanifest",
  icons: {
    icon: [
      { url: "/curio/m-said-icon-192.png", sizes: "192x192", type: "image/png" },
      { url: "/curio/m-said-icon-512.png", sizes: "512x512", type: "image/png" },
    ],
    apple: [{ url: "/curio/m-said-icon-192.png", sizes: "192x192", type: "image/png" }],
  },
  appleWebApp: {
    capable: true,
    title: "M said",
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
  themeColor: "#1F1E1C",
};

export default function MSaidCaptureLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return children;
}
