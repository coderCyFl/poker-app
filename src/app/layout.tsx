import type { Metadata } from "next";
import { ThemeProvider } from "@/components/ThemeProvider";
import { base } from "@/components/Artwork";
import "./globals.css";
export const viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  interactiveWidget: "resizes-content",
} as const;
export const metadata: Metadata = {
  title: "P.K",
  applicationName: "P.K",
  description:
    "Play poker, mixed rotations, Blackjack and Baccarat solo or with friends using play chips.",
  manifest: base + "/manifest.webmanifest",
  icons: { apple: base + "/apple.png", icon: base + "/pk.svg" },
  appleWebApp: { title: "P.K", capable: true },
};
const restore = `try{const p=JSON.parse(localStorage.getItem("pk.preferences")||"{}");document.documentElement.dataset.theme=p.theme==="system"?(matchMedia("(prefers-color-scheme:light)").matches?"cloud":"midnight"):p.theme||"midnight"}catch{}`;
export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: restore }} />
      </head>
      <body>
        <ThemeProvider>{children}</ThemeProvider>
      </body>
    </html>
  );
}
