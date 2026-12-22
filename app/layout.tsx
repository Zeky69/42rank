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

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#e9ebef" },
    { media: "(prefers-color-scheme: dark)", color: "#0f1014" },
  ],
};

// Exécuté avant le premier affichage, pour éviter un flash clair. Sans choix
// enregistré, le thème suit celui de l'appareil, même s'il change en cours de route.
const THEME_SCRIPT = `(function(){
var q=matchMedia("(prefers-color-scheme: dark)");
function set(){var t=null;try{t=localStorage.getItem("theme")}catch(e){}
document.documentElement.dataset.theme=t==="dark"||t==="light"?t:q.matches?"dark":"light"}
set();q.addEventListener("change",set)})()`;

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="fr" className={grotesk.variable} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body>
        {children}
      </body>
    </html>
  );
}
