export const runtime = "nodejs";

import { Decimal } from "decimal.js";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { getPayloadClient } from "@/lib/payload";
import {
    createCheckoutSession,
    generateCheckoutSignature,
} from "@/lib/paytiko";
import { getProgramMappings } from "@/lib/program-mappings";
import { getRegionFromCountryCode, toCountryCode } from "@/lib/utils";
import { generateIncrementalOrderNumber } from "@/utils/orderNumber";

interface SelectedAddOnPayload {
    addOnId: string;
    priceIncreasePercentage?: number;
    metadata?: Record<string, unknown>;
}

interface PaytikoCheckoutRequest {
    amount: number;
    currency?: string; // default USD
    programId: string;
    accountSize: string;
    tierId?: string;
    purchasePrice: number;
    totalPrice: number;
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
    customerData: {
        firstName: string;
        lastName: string;
        email: string;
        phone: string;
        address?: string;
        city?: string;
        state?: string;
        postalCode?: string;
        country?: string; // ISO 3166-1 alpha-2
    };
}

export async function POST(request: NextRequest) {
    try {
        // Read body once safely using a cloned request to allow raw logging if needed
        const contentType = request.headers.get("content-type") || "";
        const rawBody = await request
            .clone()
            .text()
            .catch(() => "");
        if (!rawBody || rawBody.trim() === "") {
            return NextResponse.json(
                { error: "Empty request body" },
                { status: 400 },
            );
        }

        let body: PaytikoCheckoutRequest;
        try {
            body = JSON.parse(rawBody) as PaytikoCheckoutRequest;
        } catch {
            return NextResponse.json(
                { error: "Invalid JSON body" },
                { status: 400 },
            );
        }

        if (process.env.PAYTIKO_DEBUG === "1") {
            console.log("[Paytiko] Incoming checkout request", {
                contentType,
                bodySize: rawBody.length,
            });
        }
        const {
            amount,
            currency = "usd",
            programId,
            accountSize,
            tierId,
            purchasePrice,
            totalPrice,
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
        } = body;

        // Basic validation
        if (
            !amount ||
            !programId ||
            !accountSize ||
            !totalPrice ||
            !customerData?.email ||
            !customerData?.firstName ||
            !customerData?.lastName ||
            !customerData?.phone
        ) {
            return NextResponse.json(
                {
                    error: "Missing required fields",
                    details:
                        "Required: amount, programId, accountSize, totalPrice, customer first/last name, email, phone.",
                },
                { status: 400 },
            );
        }

        if (amount <= 0 || totalPrice <= 0) {
            return NextResponse.json(
                {
                    error: "Invalid amount",
                    details: "Amount must be greater than zero.",
                },
                { status: 400 },
            );
        }

        const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
        if (!emailRegex.test(customerData.email)) {
            return NextResponse.json(
                {
                    error: "Invalid email",
                    details: "Please provide a valid email address.",
                },
                { status: 400 },
            );
        }

        const payload = await getPayloadClient();

        const idempotencyKey = `${customerData.email}-${programId}-${accountSize}-${Date.now()}`;

        // Create purchase record
        const calculatedRegion =
            region || getRegionFromCountryCode(customerData.country);

        let generatedOrderNumber = orderNumber;
        if (!generatedOrderNumber || generatedOrderNumber.trim() === "") {
            generatedOrderNumber = await generateIncrementalOrderNumber();
        }
        generatedOrderNumber = String(generatedOrderNumber).trim();

        const purchaseData = {
            program: String(programId),
            accountSize,
            purchasePrice,
            totalPrice,
            currency: currency.toUpperCase() as "USD" | "EUR" | "GBP",
            status: "pending" as const,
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
                    phone: customerData.phone,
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
                idempotencyKey,
            },
        };

        const purchase = await payload.create({
            collection: "purchases",
            // biome-ignore lint/suspicious/noExplicitAny: Payload CMS type workaround
            data: purchaseData as any,
        });

        // Track created purchase id for debugging and potential future usage
        const _createdPurchaseId = purchase.id;

        // Build Paytiko checkout payload
        const timestamp = Math.floor(Date.now() / 1000);
        const paytikoCurrency = (currency || "USD").toUpperCase();
        const normalizedCountry = toCountryCode(customerData.country);
        if (!normalizedCountry) {
            return NextResponse.json(
                {
                    error: "Invalid country",
                    details:
                        "A valid 2-letter country code or recognizable country name is required.",
                },
                { status: 400 },
            );
        }
        const countryCode = normalizedCountry.toUpperCase();
        const emailForSig = (customerData.email || "").trim();
        const signature = generateCheckoutSignature(
            emailForSig,
            timestamp,
            process.env.PAYTIKO_MERCHANT_SECRET || "",
        );

        const checkoutBody = {
            firstName: customerData.firstName,
            lastName: customerData.lastName,
            email: emailForSig,
            currency: paytikoCurrency,
            countryCode,
            orderId: String(purchase.orderNumber || purchase.id),
            lockedAmount: new Decimal(amount).toDecimalPlaces(2).toNumber(),
            phone: customerData.phone,
            city: customerData.city || "",
            street: customerData.address || "",
            region: customerData.state || "",
            zipCode: customerData.postalCode || "",
            signature,
            timestamp,
            isPayOut: false,
            cashierDescription: `Order ${purchase.orderNumber} - ${programName || "Program"} ${accountSize}`,
            useEventBasedRedirects: true,
        };

        if (process.env.PAYTIKO_DEBUG === "1") {
            const maskEmail = (e: string) => {
                const [user, domain] = e.split("@");
                if (!user || !domain) return "***";
                const u =
                    user.length <= 2
                        ? `${user[0] || "*"}*`
                        : `${user[0]}***${user[user.length - 1]}`;
                return `${u}@${domain}`;
            };
            const maskPhone = (p?: string) =>
                p ? p.replace(/\d(?=\d{2})/g, "*") : "";

            console.log("[Paytiko] Outbound checkout body (sanitized)", {
                orderId: checkoutBody.orderId,
                email: maskEmail(checkoutBody.email),
                currency: checkoutBody.currency,
                countryCode: checkoutBody.countryCode,
                lockedAmount: checkoutBody.lockedAmount,
                phone: maskPhone(checkoutBody.phone),
                city: Boolean(checkoutBody.city),
                street: Boolean(checkoutBody.street),
                region: Boolean(checkoutBody.region),
                zipCode: Boolean(checkoutBody.zipCode),
                timestamp: checkoutBody.timestamp,
                signaturePrefix: String(checkoutBody.signature).slice(0, 8),
                signatureEncoding:
                    process.env.PAYTIKO_SIGNATURE_ENCODING || "base64",
                lowerEmailForSig: ["1", "true", "yes"].includes(
                    String(
                        process.env.PAYTIKO_LOWERCASE_EMAIL_FOR_SIGNATURE || "",
                    ).toLowerCase(),
                ),
            });
        }

        // Minimal diagnostic logging (no PII / no secrets)
        console.log("[Paytiko] Creating checkout", {
            coreUrl: process.env.PAYTIKO_CORE_URL || "https://core.paytiko.com",
            env: process.env.PAYTIKO_ENV || "PRODUCTION",
            orderId: String(purchase.orderNumber || purchase.id),
            currency: paytikoCurrency,
            countryCode,
            hasPhone: Boolean(customerData.phone),
            ...(process.env.PAYTIKO_DEBUG === "1"
                ? {
                      ts: timestamp,
                      sigPrefix: signature.slice(0, 8),
                      sigEncoding: "hex",
                      lowerEmailForSig: ["1", "true", "yes"].includes(
                          String(
                              process.env
                                  .PAYTIKO_LOWERCASE_EMAIL_FOR_SIGNATURE || "",
                          ).toLowerCase(),
                      ),
                  }
                : {}),
        });

        const checkout = await createCheckoutSession(checkoutBody);
        if (!checkout.ok) {
            console.error("[Paytiko] Checkout failed", {
                status: checkout.status,
                errorMessage: checkout.error?.errorMessage,
            });
            // Mark purchase failed on error from Paytiko
            try {
                await payload.update({
                    collection: "purchases",
                    id: purchase.id,
                    data: {
                        status: "failed",
                        notes: `Paytiko checkout failed: ${checkout.error?.errorMessage || checkout.status}`,
                        metadata: {
                            ...(purchase.metadata as object),
                            paytikoCheckoutError: checkout.error,
                            paytikoStatusCode: checkout.status,
                            failedAt: new Date().toISOString(),
                        },
                    },
                });
            } catch (updateError) {
                console.error(
                    "Failed to mark purchase as failed:",
                    updateError,
                );
            }

            return NextResponse.json(
                {
                    error: "Failed to initialize Paytiko checkout",
                    details: checkout.error?.errorMessage || "Unknown error",
                },
                { status: 502 },
            );
        }

        // Persist mapping info if available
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
            cashierSessionToken: checkout.data.cashierSessionToken,
            orderId: String(purchase.orderNumber || purchase.id),
            purchase: {
                id: purchase.id,
                status: purchase.status,
                orderNumber: purchase.orderNumber,
            },
        });
    } catch (error) {
        console.error("Error in Paytiko checkout API:", error);
        return NextResponse.json(
            {
                error: "Failed to initialize Paytiko checkout",
                details:
                    error instanceof Error ? error.message : "Unknown error",
            },
            { status: 500 },
        );
    }
}
