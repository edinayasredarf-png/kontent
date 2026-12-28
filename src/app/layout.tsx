import type { Metadata, Viewport } from "next";
import { Inter } from "next/font/google";
import "./globals.css";
import "./posting.css";
import { CookieNotice } from "@/components/CookieNotice";
import { UiEnhancer } from "@/components/UiEnhancer";
import { SITE } from "@/lib/site";

const inter = Inter({ subsets: ["latin", "cyrillic"], variable: "--font-inter" });

export const metadata: Metadata = {
  metadataBase: new URL(SITE),
  title: { default: "Контент-завод — Единая среда", template: "%s · Контент-завод" },
  description: "Платформа автоматического контента: бренды, заводы, публикации.",
  robots: { index: false },
};

export const viewport: Viewport = { colorScheme: "light dark", themeColor: [{ media: "(prefers-color-scheme: light)", color: "#ffffff" }, { media: "(prefers-color-scheme: dark)", color: "#0e1020" }] };

// Тема из cookie применяется до отрисовки страницы — без вспышки светлой темы у тех, кто выбрал тёмную. «Как в системе» решает CSS.
const THEME_SCRIPT = `(function(){try{if(!/(?:^|; )lt_cookie_preferences=1[01](?:;|$)/.test(document.cookie))return;var m=document.cookie.match(/(?:^|; )lt_theme=(light|dark)/);if(m)document.documentElement.setAttribute('data-theme',m[1])}catch(e){}})()`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ru" className={inter.variable} suppressHydrationWarning>
      <head><script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} /></head>
      <body className="min-h-screen">
        {children}<CookieNotice /><UiEnhancer />
      </body>
    </html>
  );
}
