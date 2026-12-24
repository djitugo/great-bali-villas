import type { Metadata } from "next";
import { Fraunces, Inter } from "next/font/google";
import Script from "next/script";
import "./globals.css";
import { Providers } from "@/components/Providers";
import { Loader } from "@/components/Loader";
import { SmoothScroll } from "@/components/SmoothScroll";
import { SiteHeader } from "@/components/nav/SiteHeader";
import { Footer } from "@/components/Footer";
import { PageTransition } from "@/components/PageTransition";
import { Chrome } from "@/components/Chrome";
import { JsonLd } from "@/components/JsonLd";
import { BASE_URL, SEO } from "@/lib/seo";
import { SITE } from "@/lib/site";

const inter = Inter({
  subsets: ["latin"],
  variable: "--font-inter",
  display: "swap",
});

const fraunces = Fraunces({
  subsets: ["latin"],
  variable: "--font-fraunces",
  display: "swap",
  weight: ["400", "500", "600", "700"],
  style: ["normal", "italic"],
});

export const metadata: Metadata = {
  metadataBase: new URL(BASE_URL),
  title: {
    default: `${SITE.name} | Private Villa Rental in Bali`,
    template: `%s · ${SITE.name}`,
  },
  description: SITE.description,
  keywords: [
    "Bali villas",
    "private villa Bali",
    "villa rental Seminyak",
    "Ubud villa",
    "Canggu villa",
    "honeymoon villa Bali",
  ],
  openGraph: {
    type: "website",
    title: `${SITE.name} | Private Villa Rental in Bali`,
    description: SITE.description,
    siteName: SITE.name,
  },
  twitter: { card: "summary_large_image" },
  verification: {
    google: SEO.site.googleVerification || undefined,
    other: SEO.site.bingVerification ? { "msvalidate.01": SEO.site.bingVerification } : undefined,
  },
};

const GA = SEO.site.googleAnalyticsId;

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" className={`${inter.variable} ${fraunces.variable} antialiased`}>
      <body className="min-h-screen">
        <JsonLd
          data={{
            "@type": "Organization",
            name: SITE.name,
            legalName: SITE.legalName,
            url: BASE_URL,
            logo: `${BASE_URL}/icon.png`,
            email: SITE.email,
            telephone: SITE.phoneOffice,
            address: { "@type": "PostalAddress", streetAddress: SITE.address, addressCountry: "ID" },
            sameAs: [SITE.social.instagram, SITE.social.facebook, SITE.social.tiktok, SITE.social.linkedin],
          }}
        />
        <Providers>
          <Loader />
          <SmoothScroll />
          <Chrome>
            <SiteHeader />
          </Chrome>
          <main>
            <PageTransition>{children}</PageTransition>
          </main>
          <Chrome>
            <Footer />
          </Chrome>
        </Providers>
        {GA && (
          <>
            <Script src={`https://www.googletagmanager.com/gtag/js?id=${GA}`} strategy="afterInteractive" />
            <Script id="ga" strategy="afterInteractive">
              {`window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments);}gtag('js',new Date());gtag('config','${GA}');`}
            </Script>
          </>
        )}
      </body>
    </html>
  );
}
