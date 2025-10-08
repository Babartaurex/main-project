import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { getBestAutoApplyCoupon } from "@/lib/coupons/auto-apply";
import { calculateDiscount } from "@/lib/coupons/calculation";
import { getPayloadClient } from "@/lib/payload";
import { findMappingByProductId } from "@/lib/program-mappings";
import { getRegionFromCountryCode } from "@/lib/utils";
import type { Platform, Program } from "@/payload-types";
import { generateIncrementalOrderNumber } from "@/utils/orderNumber";

interface BillingDetails {
    first_name: string;
    last_name: string;
    address_1?: string;
    address_2?: string;
    city?: string;
    postcode?: string;
    country?: string;
    email: string;
    phone?: string;
}

interface CreatePendingOrderRequest {
    billing_details: BillingDetails;
    product_id: number; // external product/variation id from Axcera checkout
    account_id: string; // external account reference to echo back in metadata
    secret_key: string; // authentication key
}

export async function POST(request: NextRequest) {
    try {
        const body: CreatePendingOrderRequest = await request.json();
        const {
            billing_details: billing,
            product_id,
            account_id,
            secret_key,
        } = body || ({} as CreatePendingOrderRequest);

        if (!billing?.email || !product_id || !account_id || !secret_key) {
            return NextResponse.json(
                {
                    error: "Missing required fields: billing_details.email, product_id, account_id, secret_key",
                },
                { status: 400 },
            );
        }

        // Validate secret key
        const expectedSecretKey = process.env.INAPP_ORDERS_SECRET_KEY;
        if (!expectedSecretKey || secret_key !== expectedSecretKey) {
            return NextResponse.json(
                { error: "Invalid secret_key" },
                { status: 401 },
            );
        }

        const payload = await getPayloadClient();

        // Find mapping by product_id and determine purchase type
        const result = await findMappingByProductId(String(product_id));
        if (!result) {
            return NextResponse.json(
                {
                    error: "No mapping found for product_id. Product may not be configured.",
                },
                { status: 400 },
            );
        }

        const { mapping, purchaseType } = result;

        // Fetch program details
        const program = (await payload.findByID({
            collection: "programs",
            id: String(mapping.program),
        })) as Program;

        if (!program) {
            return NextResponse.json(
                { error: "Program not found" },
                { status: 400 },
            );
        }

        // Fetch platform details
        const platforms = await payload.find({
            collection: "platforms",
            where: { slug: { equals: mapping.platformId } },
            limit: 1,
        });
        const platform = platforms.docs[0] as Platform | undefined;

        // Find pricing tier by matching tier.id or generated ID
        const pricingTier = program.pricingTiers?.find((tier, index) => {
            // Match by tier.id if it exists
            if (tier.id && tier.id === mapping.tierId) {
                return true;
            }
            // Match by generated ID format: tier-{index}-{accountSize}
            const generatedId = `tier-${index}-${tier.accountSize?.replace(/[^a-zA-Z0-9]/g, "-").toLowerCase()}`;
            return generatedId === mapping.tierId;
        });

        // Use the actual accountSize from the tier or format the tierId
        const formattedAccountSize =
            pricingTier?.accountSize ||
            (mapping.tierId.startsWith("$")
                ? mapping.tierId
                : `$${mapping.tierId.toUpperCase()}`);

        const tierPrice = pricingTier?.price || 0;

        // Check for auto-apply coupons
        let finalPurchasePrice = tierPrice;
        let finalTotalPrice = tierPrice;
        let appliedCouponCode: string | undefined;

        try {
            const autoApplyResult = await getBestAutoApplyCoupon({
                userId: undefined,
                userEmail: billing.email,
                programId: String(mapping.program),
                accountSize: formattedAccountSize,
                orderAmount: tierPrice,
                urlParams: new URLSearchParams(),
            });

            if (autoApplyResult.success && autoApplyResult.coupon) {
                const coupon = autoApplyResult.coupon;

                // Calculate discounted price
                const discountCalc = calculateDiscount({
                    originalPrice: tierPrice,
                    discountType: coupon.discount.type,
                    discountValue: coupon.discount.value,
                });

                finalPurchasePrice = discountCalc.finalPrice;
                finalTotalPrice = discountCalc.finalPrice;

                // Only store coupon code for non-reset orders
                if (purchaseType !== "reset-order") {
                    appliedCouponCode = coupon.code;
                }

                console.log(
                    `Auto-applied ${purchaseType === "reset-order" ? "discount (no code)" : `coupon ${coupon.code}`}: ${tierPrice} -> ${finalTotalPrice}`,
                );
            }
        } catch (error) {
            console.error("Error applying auto-apply coupon:", error);
            // Continue without coupon if there's an error
        }

        // Calculate region from country code
        const region = getRegionFromCountryCode(billing.country);

        // Build program details string
        const programDetails = `${formattedAccountSize} - ${program.name}${platform ? ` - ${platform.name}` : ""}`;

        // Generate order number
        const orderNumber = await generateIncrementalOrderNumber();

        // Create a pending purchase record
        const purchase = await payload.create({
            collection: "purchases",
            data: {
                program: Number(mapping.program),
                accountSize: formattedAccountSize,
                purchasePrice: finalPurchasePrice,
                totalPrice: finalTotalPrice,
                currency: "USD",
                status: "pending",
                purchaseType: purchaseType,
                orderNumber,
                programName: program.name,
                programType: program.category,
                platformSlug: mapping.platformId,
                platformName: platform?.name || mapping.platformId,
                programDetails: programDetails,
                customerName:
                    `${billing.first_name || ""} ${billing.last_name || ""}`.trim() ||
                    "Unknown",
                customerEmail: billing.email,
                region: region as
                    | "africa"
                    | "asia"
                    | "europe"
                    | "latin-america"
                    | "middle-east"
                    | "north-america"
                    | "oceania"
                    | "south-asia"
                    | "other",
                discountCode: appliedCouponCode,
                billingAddress: {
                    address: billing.address_1 || "",
                    city: billing.city || "",
                    state: "",
                    postalCode: billing.postcode || "",
                    country: billing.country || "",
                },
                metadata: {
                    account_id,
                    source: "inapp-orders:create-pending",
                    customerEmail: billing.email,
                    customerFirstName: billing.first_name,
                    customerLastName: billing.last_name,
                    customerPhone: billing.phone,
                    tierId: mapping.tierId,
                    platformId: mapping.platformId,
                    productId: mapping.productId,
                    variationId: String(product_id),
                    originalPrice: tierPrice,
                    appliedDiscount: appliedCouponCode
                        ? tierPrice - finalTotalPrice
                        : 0,
                },
                // biome-ignore lint/suspicious/noExplicitAny: Payload CMS type workaround
            } as any,
        });

        // Build internal payment page URL (without locale prefix for English)
        const origin = request.nextUrl.origin;
        const paymentUrl = new URL(
            `${origin}/orders/${purchase.orderNumber}/pay`,
        );
        paymentUrl.searchParams.set("checkout-login-token", "1");
        paymentUrl.searchParams.set("email", billing.email);
        paymentUrl.searchParams.set("product_id", String(product_id));

        return NextResponse.json({
            success: true,
            order_id: purchase.id,
            payment_url: paymentUrl.toString(),
        });
    } catch (error) {
        console.error("Error in create-pending order API:", error);
        return NextResponse.json(
            { error: "Failed to create pending order" },
            { status: 500 },
        );
    }
}
