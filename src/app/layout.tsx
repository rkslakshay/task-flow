import type { Metadata, Viewport } from "next";
import { headers } from "next/headers";
import { GeistMono } from "geist/font/mono";
import { GeistSans } from "geist/font/sans";
import localFont from "next/font/local";
import { Toaster } from "sonner";
import "./globals.css";

const display = localFont({
  src: "../../node_modules/@fontsource/instrument-serif/files/instrument-serif-latin-400-normal.woff2",
  variable: "--font-display-serif",
  display: "swap",
});

export const metadata: Metadata = {
  title: { default: "TaskFlow", template: "%s · TaskFlow" },
  description: "Tasks, projects, habits, focus and goals in one calm, local-first workspace.",
  manifest: "/manifest.webmanifest",
  icons: { icon: "/icon.svg", apple: "/icons/icon-192.png" },
  appleWebApp: { capable: true, title: "TaskFlow", statusBarStyle: "black-translucent" },
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: dark)", color: "#24251f" },
    { media: "(prefers-color-scheme: light)", color: "#f4ebdd" },
  ],
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

// Runs before first paint so the saved theme never flashes. Light (Warm Cream) is the default.
const themeScript = `(function(){try{var t=localStorage.getItem('tf-theme')||'light';var a=localStorage.getItem('tf-accent')||'mint';if(t==='system'){t=matchMedia('(prefers-color-scheme: light)').matches?'light':'dark'}var e=document.documentElement;e.dataset.theme=t;e.dataset.accent=a}catch(_){document.documentElement.dataset.theme='light'}})()`;

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  // The Content-Security-Policy nonce for this request (src/proxy.ts); absent in development.
  const nonce = (await headers()).get("x-nonce") ?? undefined;
  return (
    <html lang="en" data-theme="light" data-accent="mint" suppressHydrationWarning className={`${GeistSans.variable} ${GeistMono.variable} ${display.variable}`}>
      <head>
        {/* Browsers hide a nonce from the DOM after parsing, so the client never sees it to compare. */}
        <script nonce={nonce} suppressHydrationWarning dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body>
        {children}
        <Toaster
          position="bottom-right"
          mobileOffset={{ bottom: "76px" }}
          toastOptions={{
            style: { background: "var(--surface-3)", border: "1px solid var(--border-strong)", color: "var(--text)", fontSize: 13 },
          }}
        />
      </body>
    </html>
  );
}
