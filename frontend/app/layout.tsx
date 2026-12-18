import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Ricoz | Maintenance operations",
  description: "Read-only HVAC and elevator monitoring with maintenance workflows.",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en"><body>{children}</body></html>;
}
