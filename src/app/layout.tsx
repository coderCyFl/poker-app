import type { Metadata } from "next";
import "./globals.css";

export const viewport = {width:"device-width", initialScale:1,viewportFit:"cover"};
export const metadata: Metadata = {
  title: "Chin’s Poker App",
  description: "Play Hold’em, Omaha, Stud and 5-Card Draw solo or with friends using play chips.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
