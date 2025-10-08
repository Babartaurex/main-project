import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { getPayloadClient } from "@/lib/payload";
import { generateIncrementalOrderNumber } from "@/utils/orderNumber";

interface CreateInAppPurchaseRequest {
    programId: string;
    accountSize: string;
    platformId: string;
    platformName?: string;
    programName: string;
    programType: "1-step" | "2-step" | "instant";
    categoryLabel: string;
    purchasePrice: number;
    totalPrice: number;
    currency: string;
    customerData: {
        firstName: string;
        lastName: string;
        email: string;
        phone: string;
        address: string;
        city: string;
        state: string;
        postalCode: string;
        country: string;
    };
    isInAppPurchase: boolean;
    clientId?: string;
    tierId?: string | null;
    couponCode?: string | null;
}

export async function POST(request: NextRequest) {
    try {
        const body: CreateInAppPurchaseRequest = await request.json();

        const {
            programId,
            accountSize,
            platformId,
            platformName,
            programName,
            programType,
            categoryLabel,
            purchasePrice,
            totalPrice,
            currency,
            customerData,
            clientId,
            tierId,
            couponCode,
        } = body;

        // Validate required fields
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

        const programDetails = `${accountSize} - ${programName} - ${categoryLabel} - ${platformName || platformId}`;

        // Generate order number
        const orderNumber = await generateIncrementalOrderNumber();

        // Create purchase record
        const purchase = await payload.create({
            collection: "purchases",
            data: {
                status: "pending",
                program: String(programId),
                accountSize,
                purchasePrice,
                totalPrice,
                currency: currency as "USD" | "EUR" | "GBP",
                orderNumber,
                customerName: `${customerData.firstName} ${customerData.lastName}`,
                customerEmail: customerData.email,
                billingAddress: {
                    address: customerData.address,
                    city: customerData.city,
                    state: customerData.state,
                    postalCode: customerData.postalCode,
                    country: customerData.country,
                },
                programDetails,
                platformSlug: platformId,
                platformName: platformName || platformId,
                programName,
                programType,
                metadata: {
                    source: "inapp-purchase",
                    isInAppPurchase: "true",
                    clientId: clientId || "",
                    tierId: tierId || "",
                    couponCode: couponCode || "",
                    customerEmail: customerData.email,
                    customerFirstName: customerData.firstName,
                    customerLastName: customerData.lastName,
                    customerPhone: customerData.phone,
                },
                // biome-ignore lint/suspicious/noExplicitAny: Payload CMS type workaround
            } as any,
        });

        return NextResponse.json({
            success: true,
            orderNumber: purchase.orderNumber,
            purchaseId: purchase.id,
        });
    } catch (error) {
        console.error("Error creating in-app purchase:", error);
        return NextResponse.json(
            {
                error:
                    error instanceof Error
                        ? error.message
                        : "Failed to create purchase",
            },
            { status: 500 },
        );
    }
}
