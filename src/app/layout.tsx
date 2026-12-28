import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";
import "./tenant-theme.css";
import type { ReactNode } from "react";
import type { Metadata, Viewport } from "next";
import { CommissionDataProvider } from "../components/commission-data";
import { ThemeProvider as NextThemesProvider } from "next-themes";
import { AppProviders } from "../providers/app-providers";
import { SITE } from "../lib/seo";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
  display: "swap",
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
  display: "swap",
});

export const metadata: Metadata = {
  metadataBase: new URL(SITE.url),
  title: { default: SITE.title, template: "%s | EthioPost" },
  description: SITE.description,
  applicationName: SITE.name,
  keywords: [
    "EthioPost",
    "Ethiopian Postal Service",
    "Digital Financial Services",
    "DFS Ethiopia",
    "agent commission",
    "commission dashboard",
  ],
  openGraph: {
    type: "website",
    locale: "en_US",
    siteName: SITE.name,
    title: SITE.title,
    description: SITE.description,
  },
  twitter: {
    card: "summary_large_image",
    title: SITE.title,
    description: SITE.description,
  },
  robots: { index: true, follow: true },
  formatDetection: { telephone: false },
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#ffffff" },
    { media: "(prefers-color-scheme: dark)", color: "#0a0a0a" },
  ],
};

const jsonLd = {
  "@context": "https://schema.org",
  "@type": "WebApplication",
  name: SITE.name,
  url: SITE.url,
  description: SITE.description,
  applicationCategory: "BusinessApplication",
  operatingSystem: "Web",
  publisher: { "@type": "Organization", name: "EthioPost", url: SITE.url },
};

export default function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
  return (
    // suppressHydrationWarning is required by next-themes (it sets the theme attribute before hydration)
    <html
      lang="en"
      suppressHydrationWarning
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col">
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, "\\u003c") }}
        />
        <CommissionDataProvider>
          <NextThemesProvider>
            <AppProviders>{children}</AppProviders>
          </NextThemesProvider>
        </CommissionDataProvider>
      </body>
    </html>
  );
}