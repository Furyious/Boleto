import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Boleto — Find your next experience",
  description: "Discover and book the best events, experiences and live shows around you.",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}