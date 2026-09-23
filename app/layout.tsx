import type { Metadata } from "next";
import "./globals.css";
import "./fonts.css";
import "./info.css";
import "./deals.css";
import "./theme.css";
import "./community.css";
import "./carousel.css";
import "./polish.css";
import "./walmart-cart-planner.css";
import "./coupon-library.css";
import "./price-history.css";
import "./search-controls.css";
import "./cart-addon-planner.css";
import "./source-freshness.css";
import "./offer-details.css";
import "./publisher-offer.css";
import "./card-layout.css";
import "./product-photos.css";
import "./shopping-filters.css";
import "./penny-section.css";

export const metadata: Metadata = {
  title: "Price Deals — Find your next great deal",
  description: "Fresh deals across electronics, gaming, clothing and more. Compare real prices, discover new drops, and shop your favorite stores.",
  other: {
    "codex-preview": "development",
  },
  icons: {
    icon: "/favicon.svg",
    shortcut: "/favicon.svg",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" data-theme="dark" suppressHydrationWarning>
      <head><script dangerouslySetInnerHTML={{__html:"try{document.documentElement.dataset.theme=localStorage.getItem('pd:theme')==='light'?'light':'dark'}catch{}"}} /></head>
      <body className="antialiased">{children}</body>
    </html>
  );
}
