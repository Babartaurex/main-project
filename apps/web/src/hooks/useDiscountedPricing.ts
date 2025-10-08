import { Decimal } from "decimal.js";
import { useEffect, useState } from "react";
import { getBestAutoApplyCouponAction } from "@/app/actions/auto-apply-coupons";
import type { ProgramWithDiscounts } from "@/data/programs";

interface UseDiscountedPricingOptions {
    program: ProgramWithDiscounts | null;
    accountSize: string | null;
    enabled?: boolean;
}

interface DiscountedPricing {
    originalPrice: number;
    discountedPrice: number;
    discountAmount: number;
    discountType?: "percentage" | "fixed";
    discountValue?: number;
    isLoading: boolean;
}

export function useDiscountedPricing({
    program,
    accountSize,
    enabled = true,
}: UseDiscountedPricingOptions): DiscountedPricing | null {
    const [pricing, setPricing] = useState<DiscountedPricing | null>(null);

    useEffect(() => {
        if (!enabled || !program || !accountSize) {
            setPricing(null);
            return;
        }

        const tier = program.pricingTiers?.find(
            (t) => t.accountSize === accountSize,
        );

        if (!tier) {
            setPricing(null);
            return;
        }

        const fetchDiscount = async () => {
            // Set loading state immediately
            setPricing({
                originalPrice: tier.price,
                discountedPrice: tier.price,
                discountAmount: 0,
                isLoading: true,
            });

            try {
                // Check if we already have cached discount for this account size
                if (program.discounts?.[accountSize]) {
                    const discount = program.discounts[accountSize];
                    setPricing({
                        originalPrice: discount.originalPrice,
                        discountedPrice: discount.discountedPrice,
                        discountAmount: discount.discountAmount,
                        discountType: discount.discountType,
                        discountValue: discount.discountValue,
                        isLoading: false,
                    });
                    return;
                }

                // Convert URLSearchParams to plain object
                const urlParams: Record<string, string> = {};
                const searchParams = new URLSearchParams(
                    window.location.search,
                );
                searchParams.forEach((value, key) => {
                    urlParams[key] = value;
                });

                // Fetch auto-apply coupons
                const result = await getBestAutoApplyCouponAction({
                    programId: program.id.toString(),
                    accountSize: accountSize,
                    orderAmount: tier.price,
                    urlParams: urlParams || {},
                });

                if (result.success && result.coupon) {
                    const { type: discountType, value: discountValue } =
                        result.coupon.discount;

                    let discountedPriceDecimal = new Decimal(tier.price);
                    let discountAmountDecimal = new Decimal(0);

                    if (discountType === "percentage") {
                        discountAmountDecimal = new Decimal(tier.price)
                            .times(discountValue)
                            .dividedBy(100);
                        discountedPriceDecimal = new Decimal(tier.price).minus(
                            discountAmountDecimal,
                        );
                    } else {
                        discountAmountDecimal = new Decimal(discountValue);
                        discountedPriceDecimal = Decimal.max(
                            0,
                            new Decimal(tier.price).minus(discountValue),
                        );
                    }

                    setPricing({
                        originalPrice: tier.price,
                        discountedPrice: discountedPriceDecimal
                            .toDecimalPlaces(0, Decimal.ROUND_CEIL)
                            .toNumber(),
                        discountAmount: discountAmountDecimal
                            .toDecimalPlaces(0, Decimal.ROUND_CEIL)
                            .toNumber(),
                        discountType,
                        discountValue,
                        isLoading: false,
                    });
                } else {
                    // No discount available
                    setPricing({
                        originalPrice: tier.price,
                        discountedPrice: tier.price,
                        discountAmount: 0,
                        isLoading: false,
                    });
                }
            } catch (error) {
                console.error("Error fetching discount:", error);
                // Fallback to no discount
                setPricing({
                    originalPrice: tier.price,
                    discountedPrice: tier.price,
                    discountAmount: 0,
                    isLoading: false,
                });
            }
        };

        fetchDiscount();
    }, [program, accountSize, enabled]);

    return pricing;
}
