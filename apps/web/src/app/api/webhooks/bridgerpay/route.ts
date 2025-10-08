export const runtime = "nodejs";

import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { recordCouponUsageAction } from "@/app/actions/coupons";
import { mapBridgerPayStatusToInternal } from "@/lib/bridgerpay";
import { getPayloadClient } from "@/lib/payload";

/**
 * BridgerPay Webhook Handler
 *
 * This endpoint receives webhook notifications from BridgerPay about transaction status updates.
 * You'll need to configure this webhook URL in your BridgerPay dashboard.
 *
 * Example webhook URL: https://yourdomain.com/api/webhooks/bridgerpay
 */

export async function POST(request: NextRequest) {
    try {
        // Get raw body for signature verification
        const rawBody = await request.text();

        if (!rawBody || rawBody.trim() === "") {
            console.error("[BridgerPay Webhook] Empty request body");
            return NextResponse.json(
                { error: "Empty request body" },
                { status: 400 },
            );
        }

        // Parse the webhook payload
        let webhookData: Record<string, unknown>;
        try {
            webhookData = JSON.parse(rawBody);
        } catch {
            console.error("[BridgerPay Webhook] Invalid JSON body");
            return NextResponse.json(
                { error: "Invalid JSON body" },
                { status: 400 },
            );
        }

        // Log full payload for debugging
        console.log(
            "[BridgerPay Webhook] Raw webhook payload:",
            JSON.stringify(webhookData, null, 2),
        );
        console.log("[BridgerPay Webhook] Headers:", {
            contentType: request.headers.get("content-type"),
            signature: request.headers.get("x-bridgerpay-signature"),
            userAgent: request.headers.get("user-agent"),
        });

        // Helper function to safely extract string value
        const extractString = (
            obj: unknown,
            ...keys: string[]
        ): string | undefined => {
            if (!obj || typeof obj !== "object") return undefined;
            for (const key of keys) {
                const value = (obj as Record<string, unknown>)[key];
                if (typeof value === "string" && value) return value;
            }
            return undefined;
        };

        // Helper function to safely extract number value
        const extractNumber = (
            obj: unknown,
            ...keys: string[]
        ): number | undefined => {
            if (!obj || typeof obj !== "object") return undefined;
            for (const key of keys) {
                const value = (obj as Record<string, unknown>)[key];
                if (typeof value === "number") return value;
            }
            return undefined;
        };

        // Extract webhook type
        const webhookType =
            extractString(webhookData, "type") ||
            extractString(
                webhookData.webhook as Record<string, unknown>,
                "type",
            );

        // BridgerPay structure: data.charge contains the transaction info
        let order_id: string | undefined;
        let status: string | undefined;
        let transaction_id: string | undefined;
        let amount: number | undefined;
        let currency: string | undefined;

        // Extract from data object
        if (webhookData.data && typeof webhookData.data === "object") {
            const dataObj = webhookData.data as Record<string, unknown>;

            // First check data level (for "approved" webhooks)
            order_id = extractString(
                dataObj,
                "order_id",
                "orderId",
                "reference",
            );

            console.log("[BridgerPay Webhook] Checking data object:", {
                dataOrderId: order_id,
                hasCharge: !!dataObj.charge,
                chargeType: typeof dataObj.charge,
            });

            // Then check charge object (for "cashier.session.close" webhooks)
            if (dataObj.charge && typeof dataObj.charge === "object") {
                const charge = dataObj.charge as Record<string, unknown>;

                // Use charge.order_id if data.order_id wasn't found
                if (!order_id) {
                    order_id = extractString(charge, "order_id", "orderId");
                }

                transaction_id = extractString(
                    charge,
                    "psp_order_id",
                    "id",
                    "uuid",
                    "transaction_id",
                    "transactionId",
                );

                console.log("[BridgerPay Webhook] Charge extraction:", {
                    order_id,
                    transaction_id,
                    chargeType: charge.type,
                });

                // Extract status and amount from attributes
                if (
                    charge.attributes &&
                    typeof charge.attributes === "object"
                ) {
                    const attributes = charge.attributes as Record<
                        string,
                        unknown
                    >;
                    status = extractString(
                        attributes,
                        "status",
                        "transaction_status",
                    );
                    amount = extractNumber(
                        attributes,
                        "amount",
                        "total_amount",
                    );
                    currency = extractString(attributes, "currency");
                }

                // Also check at charge level
                if (!status) status = extractString(charge, "status", "type");
                if (!amount) amount = extractNumber(charge, "amount");
                if (!currency) currency = extractString(charge, "currency");
            }
        }

        // Fallback: try top level
        if (!order_id)
            order_id = extractString(
                webhookData,
                "order_id",
                "orderId",
                "reference",
            );
        if (!status)
            status = extractString(
                webhookData,
                "status",
                "transaction_status",
                "state",
            );
        if (!transaction_id)
            transaction_id = extractString(
                webhookData,
                "transaction_id",
                "transactionId",
                "id",
            );
        if (!amount)
            amount = extractNumber(webhookData, "amount", "transaction_amount");
        if (!currency)
            currency = extractString(
                webhookData,
                "currency",
                "transaction_currency",
            );

        console.log("[BridgerPay Webhook] Extracted fields:", {
            webhookType,
            order_id,
            status,
            transaction_id,
            amount,
            currency,
        });

        // Only process "approved" and "declined" webhooks
        if (webhookType !== "approved" && webhookType !== "declined") {
            console.log(
                "[BridgerPay Webhook] Ignoring webhook type:",
                webhookType,
            );
            return NextResponse.json(
                {
                    message: "Webhook received",
                    note: `Webhook type '${webhookType}' is not processed (only 'approved' and 'declined')`,
                },
                { status: 200 },
            );
        }

        if (!order_id) {
            console.error("[BridgerPay Webhook] Missing order_id", {
                webhookType,
                availableKeys: Object.keys(webhookData),
            });

            // Return 200 to acknowledge receipt even if we can't process
            return NextResponse.json(
                {
                    message: "Webhook received",
                    note: "Could not extract order_id from payload",
                },
                { status: 200 },
            );
        }

        // Use webhook type as status if not explicitly set
        if (!status && webhookType) {
            status = webhookType;
            console.log(
                "[BridgerPay Webhook] Using webhook type as status:",
                status,
            );
        }

        const payload = await getPayloadClient();

        // Find the purchase by order number
        const purchases = await payload.find({
            collection: "purchases",
            where: {
                orderNumber: {
                    equals: order_id,
                },
            },
            limit: 1,
        });

        if (!purchases.docs || purchases.docs.length === 0) {
            console.error("[BridgerPay Webhook] Purchase not found", {
                orderId: order_id,
            });
            return NextResponse.json(
                { error: "Purchase not found" },
                { status: 404 },
            );
        }

        const purchase = purchases.docs[0];

        // Ensure status is defined
        if (!status) {
            console.error(
                "[BridgerPay Webhook] Status is missing after extraction",
            );
            return NextResponse.json(
                {
                    message:
                        "Webhook received but status could not be determined",
                },
                { status: 200 },
            );
        }

        const internalStatus = mapBridgerPayStatusToInternal(status);

        // Extract additional payment details from webhook
        const chargeData =
            webhookData.data && typeof webhookData.data === "object"
                ? ((webhookData.data as Record<string, unknown>).charge as
                      | Record<string, unknown>
                      | undefined)
                : undefined;

        const attributes =
            chargeData?.attributes && typeof chargeData.attributes === "object"
                ? (chargeData.attributes as Record<string, unknown>)
                : undefined;

        const sourceInfo =
            attributes?.source && typeof attributes.source === "object"
                ? (attributes.source as Record<string, unknown>)
                : undefined;

        // Update purchase status with comprehensive payment details
        const updateData: Record<string, unknown> = {
            status: internalStatus,
            paymentMethod:
                extractString(attributes, "payment_method") || "credit_card",
            metadata: {
                ...(purchase.metadata as object),
                // BridgerPay transaction details
                bridgerPayTransactionId: transaction_id,
                bridgerPayChargeId: extractString(chargeData, "id", "uuid"),
                bridgerPayStatus: status,
                bridgerPayAmount: amount,
                bridgerPayCurrency: currency,
                bridgerPayPspName: extractString(
                    webhookData.data as Record<string, unknown>,
                    "psp_name",
                ),
                bridgerPayMidAlias: extractString(attributes, "mid_alias"),

                // Card details (if applicable)
                bridgerPayCardBrand: extractString(attributes, "card_brand"),
                bridgerPayCardLast4: extractString(attributes, "card_number"),
                bridgerPayCardMasked: extractString(
                    attributes,
                    "card_masked_number",
                ),

                // Customer verification
                bridgerPayCustomerEmail: extractString(sourceInfo, "email"),
                bridgerPayCustomerIp: extractString(sourceInfo, "ip_address"),

                // Timestamps
                bridgerPayCreatedAt: extractNumber(attributes, "created_at"),
                bridgerPayUpdatedAt: new Date().toISOString(),
                bridgerPayWebhookReceived: true,
                bridgerPayWebhookType: webhookType,
            },
        };

        // Add transaction ID if completed
        if (internalStatus === "completed" && transaction_id) {
            updateData.transactionId = transaction_id;
        }

        // Add notes for status changes
        const cardInfo = attributes?.card_brand
            ? ` (${attributes.card_brand} ending in ${attributes.card_number})`
            : "";

        if (internalStatus === "completed") {
            updateData.notes = `Payment approved via BridgerPay${cardInfo}. Transaction ID: ${transaction_id}`;
        } else if (internalStatus === "failed") {
            const declineReason =
                extractString(attributes, "decline_reason") || status;
            updateData.notes = `Payment declined via BridgerPay. Reason: ${declineReason}`;
        } else if (internalStatus === "cancelled") {
            updateData.notes = `Payment cancelled via BridgerPay. Status: ${status}`;
        }

        await payload.update({
            collection: "purchases",
            id: purchase.id,
            data: updateData,
        });

        console.log("[BridgerPay Webhook] Purchase updated", {
            purchaseId: purchase.id,
            orderId: order_id,
            status: internalStatus,
            transactionId: transaction_id,
        });

        // Record coupon usage if completed and discount code exists
        try {
            if (internalStatus === "completed") {
                const discountCode = (
                    purchase as unknown as {
                        discountCode?: string;
                    }
                ).discountCode;

                if (discountCode) {
                    // Find coupon by code
                    const couponRes = await payload.find({
                        collection: "coupons",
                        where: { code: { equals: discountCode.toUpperCase() } },
                        limit: 1,
                    });

                    const customerEmail = (
                        purchase as unknown as {
                            customerEmail?: string;
                        }
                    ).customerEmail as string;

                    if (couponRes.docs[0] && customerEmail) {
                        const programId =
                            typeof (
                                purchase as unknown as { program?: unknown }
                            ).program === "string"
                                ? ((purchase as unknown as { program?: string })
                                      .program as string)
                                : typeof (
                                        purchase as unknown as {
                                            program?: unknown;
                                        }
                                    ).program === "object" &&
                                    (
                                        purchase as unknown as {
                                            program?: { id?: string | number };
                                        }
                                    ).program !== null
                                  ? String(
                                        (
                                            (
                                                purchase as unknown as {
                                                    program?: {
                                                        id?: string | number;
                                                    };
                                                }
                                            ).program as {
                                                id?: string | number;
                                            }
                                        )?.id ?? "",
                                    )
                                  : "";

                        const accountSize = (
                            purchase as unknown as {
                                accountSize?: string;
                            }
                        ).accountSize as string;

                        const meta = ((
                            purchase as unknown as {
                                metadata?: Record<string, unknown> | null;
                            }
                        ).metadata || {}) as Record<string, unknown>;

                        const purchasePrice = Number(
                            (purchase as unknown as { purchasePrice?: number })
                                .purchasePrice || 0,
                        );
                        const originalPrice = Number(
                            (meta.originalPrice as number | undefined) ??
                                purchasePrice,
                        );
                        const discountAmount = Number(
                            (meta.appliedDiscount as number | undefined) ??
                                Math.max(0, originalPrice - purchasePrice),
                        );

                        const currencyRaw = (
                            updateData.metadata as {
                                bridgerPayCurrency?: string;
                            }
                        )?.bridgerPayCurrency;
                        const currencyUpper = (
                            currencyRaw || "USD"
                        ).toUpperCase();
                        const currency = ["USD", "EUR", "GBP"].includes(
                            currencyUpper,
                        )
                            ? (currencyUpper as "USD" | "EUR" | "GBP")
                            : "USD";

                        await recordCouponUsageAction(
                            {
                                couponId: String(couponRes.docs[0].id),
                                customerEmail,
                                programId,
                                accountSize: accountSize || "",
                                originalPrice,
                                discountAmount,
                                finalPrice: purchasePrice,
                                orderReference:
                                    ((
                                        purchase as unknown as {
                                            orderNumber?: string;
                                        }
                                    ).orderNumber as string) ||
                                    String(purchase.id),
                                paymentMethod:
                                    (updateData.paymentMethod as string) ||
                                    "credit_card",
                                currency,
                                metadata: {
                                    provider: "bridgerpay",
                                    chargeId: (
                                        updateData.metadata as {
                                            bridgerPayChargeId?: string;
                                        }
                                    )?.bridgerPayChargeId,
                                },
                            },
                            undefined,
                            undefined,
                        );
                    }
                }
            }
        } catch (usageError) {
            console.error(
                "Error recording coupon usage for BridgerPay payment:",
                usageError,
            );
        }

        // Return success response
        return NextResponse.json(
            {
                success: true,
                message: "Webhook processed successfully",
                purchaseId: purchase.id,
                status: internalStatus,
            },
            { status: 200 },
        );
    } catch (error) {
        console.error("[BridgerPay Webhook] Error processing webhook:", error);
        return NextResponse.json(
            {
                error: "Internal server error",
                details:
                    error instanceof Error ? error.message : "Unknown error",
            },
            { status: 500 },
        );
    }
}

// Support GET requests for webhook verification (if BridgerPay requires it)
export async function GET(request: NextRequest) {
    // Some payment providers send verification requests via GET
    // Implement based on BridgerPay's requirements
    const challenge = request.nextUrl.searchParams.get("challenge");

    if (challenge) {
        return NextResponse.json({ challenge }, { status: 200 });
    }

    return NextResponse.json(
        { message: "BridgerPay webhook endpoint is active" },
        { status: 200 },
    );
}
