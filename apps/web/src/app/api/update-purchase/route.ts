import { Decimal } from "decimal.js";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { getPayloadClient } from "@/lib/payload";

interface UpdatePurchaseRequest {
    purchaseId: string;
    selectedAddOns: Array<{
        addOnId: string;
        priceIncreasePercentage: number;
        metadata?: Record<string, unknown>;
    }>;
    totalPrice: number;
    addOnValue: number;
    purchasePrice?: number;
    couponCode?: string | null;
}

export async function POST(request: NextRequest) {
    try {
        const body: UpdatePurchaseRequest = await request.json();
        const {
            purchaseId,
            selectedAddOns,
            totalPrice,
            addOnValue,
            purchasePrice,
            couponCode,
        } = body;

        // Validate required fields
        if (!purchaseId) {
            return NextResponse.json(
                { error: "Purchase ID is required" },
                { status: 400 },
            );
        }

        const payload = await getPayloadClient();

        // Get the existing purchase
        const existingPurchase = await payload.findByID({
            collection: "purchases",
            id: purchaseId,
        });

        if (!existingPurchase) {
            return NextResponse.json(
                { error: "Purchase not found" },
                { status: 404 },
            );
        }

        // Only allow updating pending purchases
        if (existingPurchase.status !== "pending") {
            return NextResponse.json(
                { error: "Can only update pending purchases" },
                { status: 400 },
            );
        }

        // Update the purchase with new add-on and coupon information
        const updatedPurchase = await payload.update({
            collection: "purchases",
            id: purchaseId,
            data: {
                hasAddOn: selectedAddOns.length > 0,
                addOnValue: new Decimal(addOnValue)
                    .toDecimalPlaces(0, Decimal.ROUND_CEIL)
                    .toNumber(),
                selectedAddOns: selectedAddOns.map((item) => ({
                    addOn: String(item.addOnId),
                    priceIncreasePercentage: item.priceIncreasePercentage,
                    ...(item.metadata ? { metadata: item.metadata } : {}),
                })),
                totalPrice: new Decimal(totalPrice)
                    .toDecimalPlaces(0, Decimal.ROUND_CEIL)
                    .toNumber(),
                ...(purchasePrice !== undefined
                    ? {
                          purchasePrice: new Decimal(purchasePrice)
                              .toDecimalPlaces(0, Decimal.ROUND_CEIL)
                              .toNumber(),
                      }
                    : {}),
                // Only update discountCode if explicitly provided (including null to remove it)
                ...(couponCode !== undefined
                    ? {
                          discountCode: couponCode?.trim() || undefined,
                      }
                    : {}),
                metadata: {
                    ...(existingPurchase.metadata as object),
                    lastUpdated: new Date().toISOString(),
                    addOnsModified: true,
                    ...(couponCode !== undefined
                        ? {
                              couponCode: couponCode?.trim() || undefined,
                          }
                        : {}),
                },
                // biome-ignore lint/suspicious/noExplicitAny: Payload CMS type workaround
            } as any,
        });

        return NextResponse.json({
            success: true,
            purchase: {
                id: updatedPurchase.id,
                status: updatedPurchase.status,
                totalPrice: updatedPurchase.totalPrice,
                addOnValue: updatedPurchase.addOnValue,
                hasAddOn: updatedPurchase.hasAddOn,
            },
        });
    } catch (error) {
        console.error("Error updating purchase:", error);
        return NextResponse.json(
            {
                error: "Failed to update purchase",
                details:
                    error instanceof Error ? error.message : "Unknown error",
            },
            { status: 500 },
        );
    }
}
