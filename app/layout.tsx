import type { Metadata } from "next";
import { Inter } from "next/font/google";
import localFont from "next/font/local";
import Script from "next/script";
import "./globals.css";
import "./styles/reading.css";
import "./styles/site.css";
import "./styles/admin.css";
import "katex/dist/katex.min.css";

// Inter for every piece of interface and reading text. A monospace face stays
// only where alignment matters: code blocks, inline code, the editor and the
// terminal card (see the --font-code rules at the end of globals.css).
const inter = Inter({
  subsets: ["latin"],
  display: "swap",
  variable: "--font-sans",
});
const codeFont = localFont({
  src: "./fonts/GeistMonoVF.woff",
  variable: "--font-code",
  weight: "100 900",
});

const faviconFileName = "1779220114566-f5843b52-d862-4e90-9c6c-6bd53c2f63e5-thierry.png";
const faviconUrl = process.env.NEXT_PUBLIC_SUPABASE_URL
  ? `${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/media/${faviconFileName}`
  : "/favicon.ico";

const themeInitScript = `
(() => {
  try {
    const key = "site-theme";
    const stored = window.localStorage.getItem(key);
    const system = window.matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark";
    const theme = stored === "light" || stored === "dark" ? stored : system;
    document.documentElement.setAttribute("data-theme", theme);
  } catch {
    document.documentElement.setAttribute("data-theme", "dark");
  }
})();
`;

/** Absolute base for share images and canonical URLs. */
function resolveMetadataBase(): URL | undefined {
  const candidates = [
    process.env.NEXT_PUBLIC_SITE_URL,
    process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : undefined,
    process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : undefined,
  ];
  for (const candidate of candidates) {
    if (!candidate) continue;
    try {
      return new URL(candidate.trim());
    } catch {
      // Try the next one.
    }
  }
  return undefined;
}

export const metadata: Metadata = {
  metadataBase: resolveMetadataBase(),
  title: process.env.NEXT_PUBLIC_SITE_NAME ?? "0x7hierri",
  description: "Dynamic portfolio powered by Supabase",
  icons: {
    icon: faviconUrl,
    shortcut: faviconUrl,
    apple: faviconUrl,
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body className={`${inter.variable} ${codeFont.variable} antialiased`}>
        <Script id="theme-init" strategy="beforeInteractive">
          {themeInitScript}
        </Script>
        {children}
      </body>
    </html>
  );
}
