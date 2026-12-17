import type { Metadata, Viewport } from "next";
import { ClientFetchInterceptor } from "@/components/providers/ClientFetchInterceptor";
import { PwaRegister } from "@/components/pwa/PwaRegister";
import { APPEARANCE_BOOTSTRAP_SCRIPT } from "@/lib/theme/appearance";
import "./globals.css";

export const metadata: Metadata = {
  title: "Curio — Taste Graph & Autonomous Memory",
  description: "Capture at Keep speed. Curate with Pinterest elegance. Engineered for Agents.",
  applicationName: "Curio",
  manifest: "/curio/manifest.webmanifest",
  icons: {
    icon: [
      { url: "/curio/icon-192.png", sizes: "192x192", type: "image/png" },
      { url: "/curio/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
    apple: [{ url: "/curio/apple-touch-icon.png", sizes: "180x180" }],
  },
  appleWebApp: { capable: true, title: "Curio", statusBarStyle: "black-translucent" },
  other: { "mobile-web-app-capable": "yes" },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#FAF9F6" },
    { media: "(prefers-color-scheme: dark)", color: "#1C1B19" },
  ],
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="h-full antialiased" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: APPEARANCE_BOOTSTRAP_SCRIPT }} />
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link
          rel="stylesheet"
          href="https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:opsz,wght@12..96,600..800&family=JetBrains+Mono:wght@400;500;600&family=Roboto+Flex:opsz,wght,GRAD@8..144,300..700,-50..150&display=swap"
        />
        <script
          dangerouslySetInnerHTML={{
            __html: `
              (function() {
                var orig = window.fetch;
                if (!orig) return;
                window.fetch = function(input, init) {
                  if (typeof input === 'string') {
                    if (input.startsWith('/api/')) input = '/curio' + input;
                  } else if (input && input.url && typeof input.url === 'string') {
                    try {
                      var u = new URL(input.url, window.location.origin);
                      if (u.pathname.startsWith('/api/')) {
                        input = new Request('/curio' + u.pathname + u.search, input);
                      }
                    } catch (e) {}
                  }
                  return orig.call(this, input, init);
                };
              })();
            `,
          }}
        />
      </head>
      <body className="min-h-full bg-background text-foreground selection:bg-[var(--brand-soft)] selection:text-[var(--brand)]">
        <ClientFetchInterceptor>{children}</ClientFetchInterceptor>
        <PwaRegister />
      </body>
    </html>
  );
}
