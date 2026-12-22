import type { Metadata, Viewport } from "next";
import { Host_Grotesk } from "next/font/google";
import "./globals.css";

const grotesk = Host_Grotesk({
  subsets: ["latin"],
  variable: "--font-grotesk",
  display: "swap",
});

export const metadata: Metadata = {
  title: "42 Rank",
  description: "Classement des étudiants 42 par campus et année de piscine",
};

export const viewport: Viewport = { themeColor: "#e9ebef" };

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="fr" className={grotesk.variable}>
      <body>
        {children}
      </body>
    </html>
  );
}
