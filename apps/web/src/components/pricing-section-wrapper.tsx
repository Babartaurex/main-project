import { connection } from "next/server";
import { getTranslations } from "next-intl/server";
import { getPrograms } from "@/data/programs";
import { normalizeLocale } from "@/lib/i18n/messages";
import { PricingSection } from "./pricing-section";

// Fallback category content in case the collection is not set up yet

export const PricingSectionWrapper = async ({ locale }: { locale: string }) => {
    await connection();

    const normalizedLocale = normalizeLocale(locale);
    // Fetch programs with discounts precomputed server-side
    const programs = await getPrograms(undefined, { locale: normalizedLocale });
    const t = await getTranslations({
        locale: normalizedLocale,
        namespace: "pricingSection",
    });

    const getFallbackCategoryContent = () => [
        {
            id: "fallback-instant",
            category: "instant" as const,
            title: t("categories.instant.title"),
            description: t("categories.instant.description"),
            benefits: [
                t("categories.instant.benefits.0"),
                t("categories.instant.benefits.1"),
                t("categories.instant.benefits.2"),
            ],
        },
        {
            id: "fallback-1-step",
            category: "1-step" as const,
            title: t("categories.1-step.title"),
            description: t("categories.1-step.description"),
            benefits: [
                t("categories.1-step.benefits.0"),
                t("categories.1-step.benefits.1"),
                t("categories.1-step.benefits.2"),
            ],
        },
        {
            id: "fallback-2-step",
            category: "2-step" as const,
            title: t("categories.2-step.title"),
            description: t("categories.2-step.description"),
            benefits: [
                t("categories.2-step.benefits.0"),
                t("categories.2-step.benefits.1"),
                t("categories.2-step.benefits.2"),
            ],
        },
    ];

    // Use localized fallback category content
    const categoryContent = getFallbackCategoryContent();

    return (
        <PricingSection programs={programs} categoryContent={categoryContent} />
    );
};
