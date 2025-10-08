import { ChevronLeftIcon, ChevronRightIcon, HomeIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Button } from "@/components/ui/button";

import { getPayloadClient } from "@/lib/payload";
// Enable ISR with 30 minute revalidation for individual FAQ pages
export const revalidate = 1800; // 30 minutes in seconds

// Types for FAQ answer structure
interface FaqAnswerChild {
    type: string;
    text?: string;
    children?: FaqAnswerChild[];
    [key: string]: unknown;
}

interface FaqDetailPageProps {
    params: Promise<{
        categorySlug: string;
        faqSlug: string;
    }>;
}

async function getFaqBySlugAndCategory(faqSlug: string, categorySlug: string) {
    const payload = await getPayloadClient();

    // First find the category
    const categoryResult = await payload.find({
        collection: "faq-categories",
        where: {
            and: [
                {
                    slug: {
                        equals: categorySlug,
                    },
                },
                {
                    isActive: {
                        equals: true,
                    },
                },
            ],
        },
    });

    if (categoryResult.docs.length === 0) {
        return null;
    }

    const category = categoryResult.docs[0];

    // Then find the FAQ within that category
    const faqResult = await payload.find({
        collection: "faqs",
        where: {
            and: [
                {
                    slug: {
                        equals: faqSlug,
                    },
                },
                {
                    category: {
                        equals: category.id,
                    },
                },
                {
                    isActive: {
                        equals: true,
                    },
                },
            ],
        },
        depth: 2,
    });

    return faqResult.docs[0] || null;
}

async function getRelatedFaqs(categoryId: string, currentFaqId: string) {
    const payload = await getPayloadClient();

    const { docs } = await payload.find({
        collection: "faqs",
        where: {
            and: [
                {
                    category: {
                        equals: categoryId,
                    },
                },
                {
                    id: {
                        not_equals: currentFaqId,
                    },
                },
                {
                    isActive: {
                        equals: true,
                    },
                },
            ],
        },
        limit: 5,
        sort: "displayOrder",
        depth: 1,
    });

    return docs;
}

export async function generateMetadata({
    params,
}: FaqDetailPageProps): Promise<Metadata> {
    const { faqSlug, categorySlug } = await params;
    const faq = await getFaqBySlugAndCategory(faqSlug, categorySlug);

    if (!faq) {
        return {
            title: "FAQ Not Found",
        };
    }

    const title = faq.metaTitle || faq.question;
    const description =
        faq.metaDescription || `Find the answer to: ${faq.question}`;

    return {
        title: `${title} | FTM FAQ`,
        description,
        openGraph: {
            title,
            description,
            type: "article",
        },
    };
}

export default async function FaqDetailPage({ params }: FaqDetailPageProps) {
    const { faqSlug, categorySlug } = await params;
    const faq = await getFaqBySlugAndCategory(faqSlug, categorySlug);

    if (!faq) {
        notFound();
    }

    const relatedFaqs = await getRelatedFaqs(
        typeof faq.category === "object"
            ? faq.category.id.toString()
            : faq.category.toString(),
        faq.id.toString(),
    );

    const categoryName =
        typeof faq.category === "object" ? faq.category.name : "FAQ";
    const faqCategorySlug =
        typeof faq.category === "object" ? faq.category.slug : "";

    return (
        <div className="mx-auto max-w-4xl space-y-6 px-4 py-12 md:px-6 lg:px-8">
            {/* FAQ Content */}
            <div className="space-y-8">
                <h1 className="font-bold text-2xl text-white lg:text-4xl">
                    {faq.question}
                </h1>

                {/* Breadcrumb */}
                <nav className="flex items-center justify-center space-x-2 text-sm text-stone-400">
                    <Link
                        href="/"
                        className="transition-colors hover:text-white"
                    >
                        <HomeIcon className="h-4 w-4" />
                    </Link>
                    <ChevronRightIcon className="h-4 w-4" />
                    <Link
                        href="/faq"
                        className="transition-colors hover:text-white"
                    >
                        FAQ
                    </Link>
                    <ChevronRightIcon className="h-4 w-4" />
                    <Link
                        href={`/faq/${faqCategorySlug}`}
                        className="transition-colors hover:text-white"
                    >
                        {categoryName}
                    </Link>
                    <ChevronRightIcon className="h-4 w-4" />
                    <span className="truncate text-white">{faq.question}</span>
                </nav>

                {/* Answer */}
                <div className="prose prose-lg prose-invert max-w-none">
                    <div className="text-stone-100/90 leading-relaxed">
                        {typeof faq.answer === "string" ? (
                            <div
                                // Note: dangerouslySetInnerHTML is used here for FAQ content
                                // which is controlled by admin users. Consider using a sanitization
                                // library like DOMPurify for production use.
                                // biome-ignore lint/security/noDangerouslySetInnerHtml: FAQ content is controlled by admin users
                                dangerouslySetInnerHTML={{ __html: faq.answer }}
                            />
                        ) : faq.answer?.root?.children ? (
                            <div>
                                {faq.answer.root.children.map(
                                    (child: FaqAnswerChild, index: number) => {
                                        if (
                                            child.type === "paragraph" &&
                                            child.children
                                        ) {
                                            const content = child.children.map(
                                                (
                                                    c: FaqAnswerChild,
                                                    cIndex: number,
                                                ) => {
                                                    if (c.type === "text") {
                                                        return (
                                                            <span
                                                                key={`${faq.id}-${child.type}-${cIndex}-${c.text?.slice(0, 10) || "text"}`}
                                                            >
                                                                {c.text}
                                                            </span>
                                                        );
                                                    }
                                                    return null;
                                                },
                                            );
                                            return (
                                                <p
                                                    key={`${faq.id}-paragraph-${index}`}
                                                    className="mb-4"
                                                >
                                                    {content}
                                                </p>
                                            );
                                        }
                                        if (
                                            child.type === "list" &&
                                            child.children
                                        ) {
                                            return (
                                                <ul
                                                    key={`${faq.id}-list-${index}`}
                                                    className="mb-4 list-inside list-disc space-y-2"
                                                >
                                                    {child.children.map(
                                                        (
                                                            listItem: FaqAnswerChild,
                                                            liIndex: number,
                                                        ) => {
                                                            if (
                                                                listItem.type ===
                                                                    "listitem" &&
                                                                listItem.children
                                                            ) {
                                                                const itemContent =
                                                                    listItem.children
                                                                        .filter(
                                                                            (
                                                                                c: FaqAnswerChild,
                                                                            ) =>
                                                                                c.type ===
                                                                                "text",
                                                                        )
                                                                        .map(
                                                                            (
                                                                                c: FaqAnswerChild,
                                                                            ) =>
                                                                                c.text,
                                                                        )
                                                                        .join(
                                                                            "",
                                                                        );
                                                                return (
                                                                    <li
                                                                        key={`${faq.id}-listitem-${liIndex}`}
                                                                    >
                                                                        {
                                                                            itemContent
                                                                        }
                                                                    </li>
                                                                );
                                                            }
                                                            return null;
                                                        },
                                                    )}
                                                </ul>
                                            );
                                        }
                                        return null;
                                    },
                                )}
                            </div>
                        ) : (
                            <p className="text-stone-400 italic">
                                Content not available
                            </p>
                        )}
                    </div>
                </div>

                {/* Tags */}
                {faq.tags && faq.tags.length > 0 && (
                    <div className="flex flex-wrap gap-2 border-white/10 border-t pt-6">
                        <span className="text-sm text-stone-400">Tags:</span>
                        {faq.tags.map((tagObj, tagIndex) => (
                            <span
                                key={`tag-${tagIndex}-${tagObj.tag}`}
                                className="inline-flex items-center rounded-full bg-white/5 px-3 py-1 text-white text-xs"
                            >
                                {tagObj.tag}
                            </span>
                        ))}
                    </div>
                )}
            </div>

            {/* Related FAQs */}
            {relatedFaqs.length > 0 && (
                <div className="space-y-6 border-white/10 border-t pt-12">
                    <h3 className="font-semibold text-white text-xl">
                        More from {categoryName}
                    </h3>
                    <div className="grid gap-4">
                        {relatedFaqs.map((relatedFaq) => (
                            <Link
                                key={relatedFaq.id}
                                href={`/faq/${faqCategorySlug}/${relatedFaq.slug}`}
                                className="group block rounded-lg border border-white/10 bg-white/5 p-4 transition-colors hover:bg-white/10"
                            >
                                <h4 className="text-white transition-colors group-hover:text-blue-400">
                                    {relatedFaq.question}
                                </h4>
                            </Link>
                        ))}
                    </div>
                </div>
            )}

            {/* Navigation */}
            <div className="flex justify-between pt-8">
                <Button variant="ghost" asChild>
                    <Link
                        href={`/faq/${faqCategorySlug}`}
                        className="flex items-center gap-2"
                    >
                        <ChevronLeftIcon className="h-4 w-4" />
                        Back to {categoryName}
                    </Link>
                </Button>

                <Button variant="ghost" asChild>
                    <Link href="/faq" className="flex items-center gap-2">
                        All FAQs
                        <ChevronRightIcon className="h-4 w-4" />
                    </Link>
                </Button>
            </div>
        </div>
    );
}
