import { withPayload } from "@payloadcms/next/withPayload";
import type { NextConfig } from "next";
import createNextIntlPlugin from "next-intl/plugin";

const withNextIntl = createNextIntlPlugin("./src/i18n.ts");

const nextConfig: NextConfig = {
    images: {
        remotePatterns: [new URL("https://fundedtradermarkets.com/**")],
    },
    async redirects() {
        return [
            // Instruments specification trading update index → holidays/market hours
            {
                source: "/instruments-specification/trading-update",
                destination:
                    "/instruments-specification/trading-update/holidays-market-hours",
                permanent: false,
            },
            {
                source: "/:locale(en|tr|de|ar|ms)/instruments-specification/trading-update",
                destination:
                    "/:locale/instruments-specification/trading-update/holidays-market-hours",
                permanent: false,
            },
            {
                source: "/checkout/success",
                destination: "/checkout/order-received",
                permanent: true,
            },
            {
                source: "/:locale(en|tr|de|ar|ms)/checkout/success",
                destination: "/:locale/checkout/order-received",
                permanent: true,
            },
            // Legacy program URLs → new program pages
            {
                source: "/1-step",
                destination: "/programs/1-step",
                permanent: true,
            },
            {
                source: "/:locale(en|tr|de|ar|ms)/1-step",
                destination: "/:locale/programs/1-step",
                permanent: true,
            },
            {
                source: "/2-step",
                destination: "/programs/2-step",
                permanent: true,
            },
            {
                source: "/:locale(en|tr|de|ar|ms)/2-step",
                destination: "/:locale/programs/2-step",
                permanent: true,
            },
            {
                source: "/ftm-instant-funding",
                destination: "/programs/instant",
                permanent: true,
            },
            {
                source: "/:locale(en|tr|de|ar|ms)/ftm-instant-funding",
                destination: "/:locale/programs/instant",
                permanent: true,
            },
            // Rename programs/instant → programs/instant-funding
            {
                source: "/programs/instant",
                destination: "/programs/instant-funding",
                permanent: true,
            },
            {
                source: "/:locale(en|tr|de|ar|ms)/programs/instant",
                destination: "/:locale/programs/instant-funding",
                permanent: true,
            },
            // Help Center → Intercom Help Center
            {
                source: "/help-center",
                destination: "https://intercom.help/fundedtradermarkets/en",
                permanent: true,
            },
            {
                source: "/:locale(en|tr|de|ar|ms)/help-center",
                destination: "https://intercom.help/fundedtradermarkets/en",
                permanent: true,
            },
        ];
    },
};

export default withPayload(withNextIntl(nextConfig));
