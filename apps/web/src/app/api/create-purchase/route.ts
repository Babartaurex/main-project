import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { getPayloadClient } from "@/lib/payload";
import { getProgramMappings } from "@/lib/program-mappings";
import { getRegionFromCountryCode } from "@/lib/utils";
import { generateIncrementalOrderNumber } from "@/utils/orderNumber";

// Order number generation moved to utils/orderNumber.ts

interface SelectedAddOnPayload {
    addOnId: string;
    priceIncreasePercentage?: number;
    metadata?: Record<string, unknown>;
}

interface CreatePurchaseRequest {
    programId: string;
    accountSize: string;
    purchasePrice: number;
    totalPrice: number;
    currency: string;
    selectedAddOns?: SelectedAddOnPayload[];
    couponCode?: string | null;
    addOnValue?: number;
    purchaseType?: "original-order" | "reset-order" | "activation-order";
    programDetails?: string;
    platformId?: string;
    platformName?: string;
    programName?: string;
    programType?: "1-step" | "2-step" | "instant" | "reset";
    region?: string;
    orderNumber?: string;
    isInAppPurchase?: boolean;
    tierId?: string;
    customerData: {
        firstName: string;
        lastName: string;
        email: string;
        phone?: string;
        address?: string;
        city?: string;
        state?: string;
        postalCode?: string;
        country?: string;
    };
}

export async function POST(request: NextRequest) {
    try {
        const body: CreatePurchaseRequest = await request.json();
        const {
            programId,
            accountSize,
            purchasePrice,
            totalPrice,
            currency,
            customerData,
            selectedAddOns = [],
            couponCode,
            addOnValue = 0,
            purchaseType = "original-order",
            programDetails,
            platformId,
            platformName,
            programName,
            programType,
            region,
            orderNumber,
            isInAppPurchase = false,
            tierId,
        } = body;

        if (
            !programId ||
            !accountSize ||
            !totalPrice ||
            !currency ||
            !customerData?.email
        ) {
            return NextResponse.json(
                {
                    error: "Missing required fields: programId, accountSize, totalPrice, currency, customerData.email",
                },
                { status: 400 },
            );
        }

        const payload = await getPayloadClient();

        try {
            const calculatedRegion =
                region || getRegionFromCountryCode(customerData.country);

            // Generate order number if not provided
            const generatedOrderNumber =
                orderNumber || (await generateIncrementalOrderNumber());

            const purchase = await payload.create({
                collection: "purchases",
                data: {
                    program: String(programId),
                    accountSize,
                    purchasePrice,
                    totalPrice,
                    currency: currency.toUpperCase() as "USD" | "EUR" | "GBP",
                    status: "pending",
                    purchaseType,
                    hasAddOn: selectedAddOns.length > 0,
                    addOnValue,
                    ...(couponCode?.trim() ? { discountCode: couponCode } : {}),
                    platformSlug: platformId,
                    platformName,
                    programDetails,
                    programName,
                    programType,
                    region: calculatedRegion as
                        | "africa"
                        | "asia"
                        | "europe"
                        | "latin-america"
                        | "middle-east"
                        | "north-america"
                        | "oceania"
                        | "south-asia"
                        | "other",
                    orderNumber: generatedOrderNumber,
                    customerName: `${customerData.firstName} ${customerData.lastName}`,
                    customerEmail: customerData.email,
                    isInAppPurchase,
                    billingAddress: {
                        address: customerData.address || "",
                        city: customerData.city || "",
                        state: customerData.state || "",
                        postalCode: customerData.postalCode || "",
                        country: customerData.country || "",
                    },
                    selectedAddOns: selectedAddOns.map((item) => ({
                        addOn: String(item.addOnId),
                        priceIncreasePercentage: item.priceIncreasePercentage,
                        ...(item.metadata ? { metadata: item.metadata } : {}),
                    })),
                    metadata: {
                        tierId,
                        platformId,
                        customerDetails: {
                            firstName: customerData.firstName,
                            lastName: customerData.lastName,
                            email: customerData.email,
                            phone: customerData.phone || "",
                            address: {
                                line1: customerData.address || "",
                                city: customerData.city || "",
                                state: customerData.state || "",
                                postalCode: customerData.postalCode || "",
                                country: customerData.country || "",
                            },
                        },
                        couponCode,
                        originalPrice: purchasePrice,
                        totalPrice,
                        addOnValue,
                        purchaseType,
                        programDetails,
                        platform: platformName || platformId,
                        createdAt: new Date().toISOString(),
                    },
                    // biome-ignore lint/suspicious/noExplicitAny: Payload CMS type workaround
                } as any,
            });

            // Persist product/variation mapping into metadata for regular orders
            try {
                const programNumericId = Number(programId);
                const platformSlug = platformId || "";
                const size = accountSize || "";
                if (programNumericId && platformSlug && size) {
                    const mappings = await getProgramMappings(programNumericId);
                    const sanitized = size
                        .replace(/[^a-zA-Z0-9]/g, "-")
                        .toLowerCase();
                    const match = mappings.find(
                        (m) =>
                            m.platformId === platformSlug &&
                            (m.tierId || "").toLowerCase().endsWith(sanitized),
                    );
                    if (match?.productId && match?.variationId) {
                        await payload.update({
                            collection: "purchases",
                            id: purchase.id,
                            data: {
                                metadata: {
                                    ...(purchase.metadata as object),
                                    productId: match.productId,
                                    variationId: match.variationId,
                                },
                            },
                        });
                    }
                }
            } catch (e) {
                console.error("Failed to persist mapping for purchase:", e);
            }

            return NextResponse.json({
                success: true,
                purchase: {
                    id: purchase.id,
                    status: purchase.status,
                },
            });
        } catch (error) {
            console.error("Error creating purchase record:", error);
            throw error;
        }
    } catch (error) {
        console.error("Error in create-purchase API:", error);
        return NextResponse.json(
            {
                error: "Failed to create purchase record",
                details:
                    error instanceof Error ? error.message : "Unknown error",
            },
            { status: 500 },
        );
    }
}
