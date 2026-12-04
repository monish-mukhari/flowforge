import type { Metadata } from "next";
import localFont from "next/font/local";
import "./globals.css";

const geistSans = localFont({
  src: "./fonts/InterVariable.ttf",
  weight: "100 900",
  variable: "--font-geist-sans",
});

const geistMono = localFont({
  src: "./fonts/GeistMonoVF.woff",
  variable: "--font-geist-mono",
});
export const metadata: Metadata = {
  title: "FlowForge",
  description:
    "Build reliable workflows with Jona, AI by FlowForge. Automate your apps, summarise data, and bring ideas to life.",
  icons: {
    icon: "/icon.svg",
    shortcut: "/icon.svg",
    apple: "/apple-icon.png",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="light" suppressHydrationWarning>
      <head>
        <script
          dangerouslySetInnerHTML={{
            __html: `try { const light = localStorage.getItem("flowforge-dark-mode") !== "true"; document.documentElement.classList.toggle("light", light); document.documentElement.classList.toggle("dark", !light); document.documentElement.dataset.sidebarCollapsed = String(localStorage.getItem("flowforge-sidebar-collapsed") === "true"); } catch {}`,
          }}
        />
      </head>
      <body className={`${geistSans.variable} ${geistMono.variable}`}>
        {children}
      </body>
    </html>
  );
}
