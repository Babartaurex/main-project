import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { recordCouponUsageAction } from "@/app/actions/coupons";
import { postAxceraWooWebhook } from "@/lib/axcera";
import {
    type ConfirmoWebhookPayload,
    getConfirmoGateway,
    mapConfirmoStatusToInternal,
} from "@/lib/confirmo";
import { getPayloadClient } from "@/lib/payload";
import { getProgramMappings } from "@/lib/program-mappings";

// Helper function to create purchase record for Confirmo payments
async function createPurchaseRecord(webhookPayload: ConfirmoWebhookPayload) {
    const payload = await getPayloadClient();

    // Extract metadata from the reference field (format: ftm-{purchaseId}-{programId}-{accountSize}-{email}-{firstName}-{lastName}-{timestamp})
    const reference = webhookPayload.reference;
    if (!reference || !reference.startsWith("ftm-")) {
        throw new Error("Invalid reference format in webhook payload");
    }

    const parts = reference.split("-");
    if (parts.length < 7) {
        throw new Error("Invalid reference format in webhook payload");
    }

    const purchaseId = parts[1];
    const _programId = parts[2];
    const _accountSize = parts[3];
    const customerEmail = decodeURIComponent(parts[4]);
    const firstName = parts[5];
    const lastName = parts[6];
    const customerName = `${firstName} ${lastName}`;

    if (!purchaseId) {
        console.error("Missing purchaseId in payment metadata");
        throw new Error("Missing purchaseId in payment metadata");
    }

    // Find existing purchase record
    try {
        const existingPurchase = await payload.findByID({
            collection: "purchases",
            id: String(purchaseId),
        });

        if (!existingPurchase) {
            console.error("Purchase record not found with ID:", purchaseId);
            throw new Error(`Purchase record not found with ID: ${purchaseId}`);
        }

        // Update the purchase record with payment details
        const updatedPurchase = await payload.update({
            collection: "purchases",
            id: existingPurchase.id,
            data: {
                status: mapConfirmoStatusToInternal(webhookPayload.status),
                paymentMethod: "crypto",
                transactionId: webhookPayload.id,
                discountCode: existingPurchase.discountCode, // Preserve discount code
                metadata: {
                    ...((existingPurchase.metadata as object) || {}),
                    gateway: "confirmo",
                    cryptoCurrency: webhookPayload.rate.currency,
                    cryptoAmount: webhookPayload.invoice.amount,
                    exchangeRate: webhookPayload.rate.rate,
                    txids: webhookPayload.txids,
                    customerData: {
                        email: customerEmail,
                        name: customerName,
                    },
                    webhookProcessedAt: new Date().toISOString(),
                },
            },
        });

        // Record coupon usage if payment succeeded and a coupon code was applied
        try {
            if (
                webhookPayload.status === "paid" ||
                webhookPayload.status === "confirmed"
            ) {
                const discountCode =
                    (updatedPurchase as unknown as { discountCode?: string })
                        .discountCode ||
                    (existingPurchase as unknown as { discountCode?: string })
                        .discountCode;

                if (discountCode) {
                    // Find coupon by code
                    const couponRes = await payload.find({
                        collection: "coupons",
                        where: {
                            code: { equals: discountCode.toUpperCase() },
                        },
                        limit: 1,
                    });

                    const customerEmail = (
                        existingPurchase as unknown as {
                            customerEmail?: string;
                        }
                    ).customerEmail as string;

                    if (couponRes.docs[0] && customerEmail) {
                        // Derive program ID
                        const programId =
                            typeof (
                                existingPurchase as unknown as {
                                    program?: unknown;
                                }
                            ).program === "string"
                                ? ((
                                      existingPurchase as unknown as {
                                          program?: string;
                                      }
                                  ).program as string)
                                : typeof (
                                        existingPurchase as unknown as {
                                            program?: unknown;
                                        }
                                    ).program === "object" &&
                                    (
                                        existingPurchase as unknown as {
                                            program?: { id?: string | number };
                                        }
                                    ).program !== null
                                  ? String(
                                        (
                                            (
                                                existingPurchase as unknown as {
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
                            existingPurchase as unknown as {
                                accountSize?: string;
                            }
                        ).accountSize as string;

                        const metaExisting = ((
                            existingPurchase as unknown as {
                                metadata?: Record<string, unknown> | null;
                            }
                        ).metadata || {}) as Record<string, unknown>;

                        const metaUpdated = ((
                            updatedPurchase as unknown as {
                                metadata?: Record<string, unknown> | null;
                            }
                        ).metadata || {}) as Record<string, unknown>;

                        const purchasePrice = Number(
                            (
                                updatedPurchase as unknown as {
                                    purchasePrice?: number;
                                }
                            ).purchasePrice ||
                                (
                                    existingPurchase as unknown as {
                                        purchasePrice?: number;
                                    }
                                ).purchasePrice ||
                                0,
                        );

                        const originalPrice = Number(
                            (metaUpdated.originalPrice as number | undefined) ??
                                (metaExisting.originalPrice as
                                    | number
                                    | undefined) ??
                                purchasePrice,
                        );

                        const discountAmount = Number(
                            (metaUpdated.appliedDiscount as
                                | number
                                | undefined) ??
                                (metaExisting.appliedDiscount as
                                    | number
                                    | undefined) ??
                                Math.max(0, originalPrice - purchasePrice),
                        );

                        // Confirmo currency is lowercase code like 'usd'
                        const currencyRaw =
                            webhookPayload.rate?.currency?.toUpperCase() ||
                            "USD";
                        const currency = ["USD", "EUR", "GBP"].includes(
                            currencyRaw,
                        )
                            ? (currencyRaw as "USD" | "EUR" | "GBP")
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
                                        updatedPurchase as unknown as {
                                            orderNumber?: string;
                                        }
                                    ).orderNumber as string) ||
                                    String(updatedPurchase.id),
                                paymentMethod: "crypto",
                                currency,
                                metadata: {
                                    provider: "confirmo",
                                    webhookId: webhookPayload.id,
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
                "Error recording coupon usage for Confirmo payment:",
                usageError,
            );
        }

        // If paid/confirmed, notify Axcera webhook
        try {
            if (
                webhookPayload.status === "paid" ||
                webhookPayload.status === "confirmed"
            ) {
                // Use purchasePrice from the purchase record (base price without add-ons)
                const total = String(
                    (existingPurchase as unknown as { purchasePrice?: number })
                        .purchasePrice || 0,
                );

                // Resolve product/variation via mappings
                let productIdNum = 0;
                let variationIdNum = 0;
                try {
                    // Handle both populated relationship and ID
                    const programId =
                        typeof existingPurchase.program === "string"
                            ? existingPurchase.program
                            : typeof existingPurchase.program === "object" &&
                                existingPurchase.program !== null
                              ? String(
                                    (
                                        existingPurchase.program as {
                                            id?: string | number;
                                        }
                                    ).id ?? "",
                                )
                              : "";
                    const platformSlug =
                        (
                            existingPurchase as unknown as {
                                platformSlug?: string;
                            }
                        ).platformSlug || "";
                    const existingMeta =
                        (existingPurchase.metadata as
                            | Record<string, unknown>
                            | null
                            | undefined) || {};
                    const tierId = (existingMeta.tierId as string) || "";

                    const accountSize =
                        (
                            existingPurchase as unknown as {
                                accountSize?: string;
                            }
                        ).accountSize || "";

                    if (programId && platformSlug) {
                        // First try: use tierId from metadata if available
                        if (tierId) {
                            const { findMapping } = await import(
                                "@/lib/program-mappings"
                            );
                            const mapping = await findMapping({
                                programId: String(programId),
                                tierId,
                                platformId: platformSlug,
                            });
                            if (mapping?.productId && mapping?.variationId) {
                                productIdNum = Number(mapping.productId);
                                variationIdNum = Number(mapping.variationId);
                            }
                        } else {
                            // Fallback: try matching by accountSize (legacy method)
                            if (accountSize) {
                                const mappings = await getProgramMappings(
                                    Number(programId) || 0,
                                );
                                const sanitized = accountSize
                                    .replace(/[^a-zA-Z0-9]/g, "-")
                                    .toLowerCase();
                                const match = mappings.find(
                                    (m) =>
                                        m.platformId === platformSlug &&
                                        m.tierId
                                            ?.toLowerCase()
                                            .endsWith(sanitized),
                                );
                                if (match) {
                                    productIdNum = Number(match.productId || 0);
                                    variationIdNum = Number(
                                        match.variationId || 0,
                                    );
                                }
                            }
                        }
                    }
                } catch (e) {
                    console.error(
                        "Failed to resolve product/variation mapping (confirmo):",
                        e,
                    );
                }

                // Resolve billing info from purchase
                const billingAddress =
                    (
                        existingPurchase as unknown as {
                            billingAddress?: {
                                address?: string;
                                city?: string;
                                state?: string;
                                postalCode?: string;
                                country?: string;
                            };
                        }
                    ).billingAddress || {};
                const countryUpper = (billingAddress.country || "")
                    .toString()
                    .toUpperCase();

                // Resolve add-on keys -> fee_lines
                const selectedAddOns =
                    (
                        existingPurchase as unknown as {
                            selectedAddOns?: Array<{ addOn?: number | string }>;
                        }
                    ).selectedAddOns || [];
                const addOnKeys: string[] = [];
                try {
                    for (const item of selectedAddOns) {
                        const addOnId =
                            typeof item.addOn === "object"
                                ? (item.addOn as { id?: number | string })?.id
                                : item.addOn;
                        if (!addOnId) continue;
                        try {
                            const addOnDoc = await payload.findByID({
                                collection: "add-ons",
                                id: String(addOnId),
                            });
                            const key = (addOnDoc as { key?: string }).key;
                            if (typeof key === "string" && key) {
                                addOnKeys.push(key);
                            }
                        } catch {
                            // ignore missing add-on
                        }
                    }
                } catch {
                    console.error("Failed to collect add-on keys (confirmo)");
                }

                const orderNumber =
                    (existingPurchase as unknown as { orderNumber?: string })
                        .orderNumber || String(existingPurchase.id);

                await postAxceraWooWebhook({
                    id: Number(orderNumber),
                    status: "completed",
                    currency: webhookPayload.rate.currency.toUpperCase(),
                    date_created: new Date().toISOString(),
                    total,
                    billing: {
                        first_name: firstName,
                        last_name: lastName,
                        company: "",
                        address_1: (billingAddress.address as string) || "",
                        address_2: "",
                        city: (billingAddress.city as string) || "",
                        state: (billingAddress.state as string) || "",
                        postcode: (billingAddress.postalCode as string) || "",
                        country: countryUpper,
                        email: customerEmail,
                        phone: "",
                    },
                    line_items: [
                        {
                            name: existingPurchase.programName || "Program",
                            product_id: variationIdNum,
                            variation_id: productIdNum,
                            total,
                        },
                    ],
                    fee_lines: addOnKeys.length
                        ? [
                              {
                                  meta_data: [
                                      {
                                          id: 4182315,
                                          key: "_wc_checkout_add_on_value",
                                          value: addOnKeys,
                                      },
                                  ],
                              },
                          ]
                        : [],
                });
            }
        } catch (webhookError) {
            console.error(
                "Axcera webhook post (confirmo) failed:",
                webhookError,
            );
        }

        return updatedPurchase;
    } catch (error) {
        console.error("Error updating purchase record:", error);
        throw error;
    }
}

export async function POST(request: NextRequest) {
    try {
        const body = await request.text();
        const signature = request.headers.get("x-confirmo-signature");

        // Validate webhook signature if callback password is configured
        const confirmoGateway = getConfirmoGateway();
        if (
            signature &&
            !confirmoGateway.validateWebhookSignature(body, signature)
        ) {
            console.error("Invalid webhook signature");
            return NextResponse.json(
                { error: "Invalid signature" },
                { status: 401 },
            );
        }

        const webhookPayload: ConfirmoWebhookPayload = JSON.parse(body);

        // Handle different webhook events based on status
        switch (webhookPayload.status) {
            case "paid":
            case "confirmed": {
                // Update purchase record
                try {
                    await createPurchaseRecord(webhookPayload);
                } catch (error) {
                    console.error(
                        "Error processing successful payment:",
                        error,
                    );
                    // Don't return an error response here as payment already succeeded
                    // Log the error and handle it separately
                }

                break;
            }

            case "expired":
            case "cancelled": {
                // Update purchase record if it exists
                try {
                    await createPurchaseRecord(webhookPayload);
                } catch (error) {
                    console.error("Error updating failed payment:", error);
                }

                break;
            }

            case "active": {
                // Update purchase record in pending state
                try {
                    await createPurchaseRecord(webhookPayload);
                } catch (error) {
                    console.error(
                        "Error updating pending payment record:",
                        error,
                    );
                }

                break;
            }

            default:
        }

        return NextResponse.json({ received: true });
    } catch (error) {
        console.error("Error processing Confirmo webhook:", error);
        return NextResponse.json(
            { error: "Webhook processing failed" },
            { status: 500 },
        );
    }
}
