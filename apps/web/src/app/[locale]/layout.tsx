import { GoogleTagManager } from "@next/third-parties/google";
import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { notFound } from "next/navigation";
import Script from "next/script";
import { NextIntlClientProvider } from "next-intl";
import { getTranslations } from "next-intl/server";
import NextTopLoader from "nextjs-toploader";
import { Providers } from "@/components/providers";
import { LOCALE_CODES } from "@/lib/i18n/locales";
import { getMessages, isSupportedLocale } from "@/lib/i18n/messages";
import type { AppLocale } from "../../../i18n.config";
import { localeMetadata } from "../../../i18n.config";

const geistSans = Geist({
    variable: "--font-geist-sans",
    subsets: ["latin"],
});

const geistMono = Geist_Mono({
    variable: "--font-geist-mono",
    subsets: ["latin"],
});

type LayoutProps = {
    children: React.ReactNode;
    params: Promise<{
        locale: string;
    }>;
};

export async function generateMetadata({
    params,
}: {
    params: Promise<{ locale: string }>;
}): Promise<Metadata> {
    const { locale: localeParam } = await params;
    const locale = localeParam as AppLocale;

    if (!isSupportedLocale(locale)) {
        return {
            title: "Funded Trader Markets",
            description:
                "Funded Trader Markets: Faster payouts, better conditions, transparent rules.",
            robots: {
                index: false,
                follow: false,
                googleBot: {
                    index: false,
                    follow: false,
                },
            },
        };
    }

    const t = await getTranslations({ locale, namespace: "metadata" });

    const defaultTitle = t("titleDefault");
    const template = t("titleTemplate");
    const description = t("description");

    return {
        metadataBase: new URL("https://fundedtradermarkets.com"),
        title: {
            default: defaultTitle,
            template,
        },
        description,
        robots: {
            index: false,
            follow: false,
            googleBot: {
                index: false,
                follow: false,
            },
        },
        openGraph: {
            siteName: t("ogSiteName"),
            type: t("ogType") as "website",
            url: "/",
        },
        twitter: {
            card: "summary_large_image",
        },
    };
}

export const generateStaticParams = () =>
    LOCALE_CODES.map((locale) => ({
        locale,
    }));

const LocaleLayout = async ({ children, params }: LayoutProps) => {
    const { locale: localeParam } = await params;

    if (!isSupportedLocale(localeParam)) {
        notFound();
    }

    const locale = localeParam as AppLocale;
    const messages = await getMessages(locale);
    const trackingId = `tracking-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
    const meta = localeMetadata[locale];

    return (
        <html lang={locale} dir={meta.dir}>
            <body
                className={`${geistSans.variable} ${geistMono.variable} antialiased`}
            >
                <NextTopLoader height={4} color="#fff" />
                <NextIntlClientProvider locale={locale} messages={messages}>
                    <Providers>{children}</Providers>
                </NextIntlClientProvider>

                <GoogleTagManager gtmId="GTM-56FTWHLW" />
                <Script
                    strategy="afterInteractive"
                    // biome-ignore lint/security/noDangerouslySetInnerHtml: Required for Tracknow tracking
                    dangerouslySetInnerHTML={{
                        __html: `
                            window.tracknow = window.tracknow || function () {
                                (window.tracknow.q = window.tracknow.q || []).push(arguments);
                            };
                            tracknow("config", { namespace: "fundedtradermarkets" });
                        `,
                    }}
                />
                <Script
                    strategy="afterInteractive"
                    src="https://static.tracknow.io/js/tracking.min.js"
                />
                <Script
                    id={trackingId}
                    strategy="afterInteractive"
                    // biome-ignore lint/security/noDangerouslySetInnerHtml: Required for dynamic script injection
                    dangerouslySetInnerHTML={{
                        __html: `
                            var head = document.head;
                            var script = document.createElement('script');
                            script.type = 'text/javascript';
                            script.src = "https://t.fundedtradermarkets.com/v1/lst/universal-script?ph=324c7198f9c9aa70fef667b1a1bed82c5e31139d37bc5694bcd53a4e5a40a9fa&tag=!clicked&ref_url=" + encodeURI(document.URL);
                            head.appendChild(script);
                        `,
                    }}
                />
                <Script
                    strategy="afterInteractive"
                    // biome-ignore lint/security/noDangerouslySetInnerHtml: Required for dynamic script injection
                    dangerouslySetInnerHTML={{
                        __html: `
                                window.intercomSettings = {
                                    api_base: "https://api-iam.intercom.io",
                                    app_id: "vb20lazv",
                                };
                            `,
                    }}
                />
            </body>
        </html>
    );
};

export default LocaleLayout;
