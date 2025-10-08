export const runtime = "nodejs";

import { Decimal } from "decimal.js";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { createBridgerPaySession, getBridgerPayConfig } from "@/lib/bridgerpay";
import { getPayloadClient } from "@/lib/payload";
import { getProgramMappings } from "@/lib/program-mappings";
import { getRegionFromCountryCode, toCountryCode } from "@/lib/utils";
import { generateIncrementalOrderNumber } from "@/utils/orderNumber";

interface SelectedAddOnPayload {
    addOnId: string;
    priceIncreasePercentage?: number;
    metadata?: Record<string, unknown>;
}

interface BridgerPayCheckoutRequest {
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

        let body: BridgerPayCheckoutRequest;
        try {
            body = JSON.parse(rawBody) as BridgerPayCheckoutRequest;
        } catch {
            return NextResponse.json(
                { error: "Invalid JSON body" },
                { status: 400 },
            );
        }

        if (process.env.BRIDGERPAY_DEBUG === "1") {
            console.log("[BridgerPay] Incoming checkout request", {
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
        const config = getBridgerPayConfig();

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
            program: Number(programId),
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
            // @ts-expect-error - Type mismatch due to dynamic field population
            data: purchaseData,
        });

        // Track created purchase id for debugging and potential future usage
        const _createdPurchaseId = purchase.id;

        // Build BridgerPay checkout payload
        const bridgerPayCurrency = (currency || "USD").toUpperCase();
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

        const sessionRequest = {
            cashier_key: config.cashierKey,
            order_id: String(purchase.orderNumber || purchase.id),
            currency: bridgerPayCurrency,
            country: countryCode,
            amount: new Decimal(amount).toDecimalPlaces(2).toNumber(),
            theme: "bright" as const,
            first_name: customerData.firstName,
            last_name: customerData.lastName,
            email: customerData.email,
            phone: customerData.phone,
            address: customerData.address || "",
            city: customerData.city || "",
            state: customerData.state || "",
            zip_code: customerData.postalCode || "",
            language: "en",
            currency_lock: true,
            amount_lock: true,
            payload: String(purchase.id), // Store purchase ID for webhook reference
            custom_data: {
                platform_id: platformId || "",
                affiliate_id: "",
                tracking_id: "",
            },
        };

        if (process.env.BRIDGERPAY_DEBUG === "1") {
            console.log("[BridgerPay] Outbound session request (sanitized)", {
                orderId: sessionRequest.order_id,
                currency: sessionRequest.currency,
                country: sessionRequest.country,
                amount: sessionRequest.amount,
                hasEmail: Boolean(sessionRequest.email),
                hasPhone: Boolean(sessionRequest.phone),
            });
        }

        // Minimal diagnostic logging (no PII / no secrets)
        console.log("[BridgerPay] Creating session", {
            apiUrl: config.apiUrl,
            env: config.environment,
            orderId: String(purchase.orderNumber || purchase.id),
            currency: bridgerPayCurrency,
            country: countryCode,
        });

        const checkout = await createBridgerPaySession(sessionRequest);

        if (process.env.BRIDGERPAY_DEBUG === "1") {
            console.log("[BridgerPay] Raw checkout response", {
                ok: checkout.ok,
                data: checkout.ok ? JSON.stringify(checkout.data) : null,
                error: !checkout.ok ? checkout.error : null,
            });
        }

        if (!checkout.ok) {
            console.error("[BridgerPay] Session creation failed", {
                error: checkout.error,
                status: checkout.status,
            });

            // Mark purchase failed on error from BridgerPay
            try {
                await payload.update({
                    collection: "purchases",
                    id: purchase.id,
                    data: {
                        status: "failed",
                        notes: `BridgerPay session failed: ${checkout.error}`,
                        metadata: {
                            ...(purchase.metadata as object),
                            bridgerPayCheckoutError: checkout.error,
                            bridgerPayStatusCode: checkout.status,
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
                    error: "Failed to initialize BridgerPay checkout",
                    details: checkout.error || "Unknown error",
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

        // Extract token from nested result
        const cashierToken = checkout.data.result?.cashier_token;

        if (!cashierToken) {
            console.error("[BridgerPay] No cashier token in response", {
                response: checkout.data,
            });
            return NextResponse.json(
                {
                    error: "BridgerPay did not return a cashier token",
                    details: "Invalid response from payment provider",
                },
                { status: 502 },
            );
        }

        return NextResponse.json({
            success: true,
            cashierToken: cashierToken,
            cashierKey: config.cashierKey, // Use the key we sent in the request
            orderId: String(purchase.orderNumber || purchase.id),
            purchase: {
                id: purchase.id,
                status: purchase.status,
                orderNumber: purchase.orderNumber,
            },
        });
    } catch (error) {
        console.error("Error in BridgerPay checkout API:", error);
        return NextResponse.json(
            {
                error: "Failed to initialize BridgerPay checkout",
                details:
                    error instanceof Error ? error.message : "Unknown error",
            },
            { status: 500 },
        );
    }
}
