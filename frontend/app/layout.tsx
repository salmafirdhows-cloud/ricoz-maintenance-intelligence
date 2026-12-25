import type { Metadata } from "next";
import "./globals.css";
import "./landing.css";

export const metadata: Metadata = {
  title: "Ricoz | Predictive building maintenance",
  description: "Bring HVAC and elevator monitoring, maintenance alerts, and work coordination into one clear workspace.",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en"><body>{children}</body></html>;
}
