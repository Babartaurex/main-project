"use client";

import { AlertTriangleIcon, Check, Lock } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import type { ProgramWithDiscounts } from "@/data/programs";
import { useDiscountedPricing } from "@/hooks/useDiscountedPricing";
import { cn } from "@/lib/utils";
import type { Platform } from "@/payload-types";

interface VariationsSelectorProps {
    programs: ProgramWithDiscounts[];
    selectedCategory: "1-step" | "2-step" | "instant";
    onCategoryChange: (category: "1-step" | "2-step" | "instant") => void;
    selectedPlan?: ProgramWithDiscounts | null;
    onPlanChange?: (plan: ProgramWithDiscounts | null) => void;
    showFeaturesOnly?: boolean;
    selectedTierIndex?: number;
    onTierChange?: (tierIndex: number) => void;
    selectedPlatform?: string;
    onPlatformChange?: (platform: string) => void;
    platforms: (Platform & { isRestricted?: boolean })[];
    userCountryCode?: string;
    userCountryName?: string;
}

interface SelectorState {
    category: "1-step" | "2-step" | "instant";
    selectedPlan: ProgramWithDiscounts | null;
    selectedTierIndex: number;
    selectedPlatform: string;
}

// Feature interface no longer needed; features are provided by Payload arrays

const formatCurrency = (amount: number) => {
    const hasCents = !Number.isInteger(amount);
    return `$${amount.toLocaleString(undefined, {
        minimumFractionDigits: hasCents ? 2 : 0,
        maximumFractionDigits: hasCents ? 2 : 0,
    })}`;
};

// Platforms are provided from Payload via props

export const VariationsSelector = ({
    programs,
    selectedCategory,
    onCategoryChange: _onCategoryChange,
    selectedPlan: sharedSelectedPlan,
    onPlanChange,
    showFeaturesOnly = false,
    selectedTierIndex: sharedTierIndex = 0,
    onTierChange,
    selectedPlatform: sharedPlatform = "",
    onPlatformChange,
    platforms,
    userCountryCode,
    userCountryName,
}: VariationsSelectorProps) => {
    const [state, setState] = useState<SelectorState>({
        category: selectedCategory,
        selectedPlan: sharedSelectedPlan || null,
        selectedTierIndex: sharedTierIndex || 0,
        selectedPlatform: sharedPlatform || "",
    });

    const hasSyncedInitialState = useRef(false);
    const {
        selectedPlan: initialSelectedPlan,
        selectedTierIndex: initialSelectedTierIndex,
        selectedPlatform: initialSelectedPlatform,
    } = state;

    // Sync internal state with shared props only on initial mount
    useEffect(() => {
        if (hasSyncedInitialState.current) {
            return;
        }

        hasSyncedInitialState.current = true;

        if (sharedSelectedPlan && !initialSelectedPlan) {
            setState((prev) => ({
                ...prev,
                selectedPlan: sharedSelectedPlan,
            }));
        }
        if (sharedTierIndex !== undefined && initialSelectedTierIndex === 0) {
            setState((prev) => ({
                ...prev,
                selectedTierIndex: sharedTierIndex,
            }));
        }
        if (sharedPlatform && !initialSelectedPlatform) {
            setState((prev) => ({
                ...prev,
                selectedPlatform: sharedPlatform,
            }));
        }
    }, [
        sharedSelectedPlan,
        sharedTierIndex,
        sharedPlatform,
        initialSelectedPlan,
        initialSelectedTierIndex,
        initialSelectedPlatform,
    ]); // Only run on mount

    const { categoryPlans, selectedPlan } = useMemo(() => {
        const categoryPlans = programs.filter(
            (plan) => plan.category === selectedCategory,
        );

        // Prioritize user's current selection, then shared selection, then first available
        let selectedPlan = null;

        // First, check if user has a valid selection for this category
        if (
            state.selectedPlan &&
            categoryPlans.some((plan) => plan.id === state.selectedPlan?.id)
        ) {
            selectedPlan = state.selectedPlan;
        }
        // If no user selection, check if shared selection is valid for this category
        else if (
            sharedSelectedPlan &&
            categoryPlans.some((plan) => plan.id === sharedSelectedPlan.id)
        ) {
            selectedPlan = sharedSelectedPlan;
        }
        // Otherwise, select first available plan
        else {
            selectedPlan = categoryPlans[0] || null;
        }

        return { categoryPlans, selectedPlan };
    }, [programs, selectedCategory, state.selectedPlan, sharedSelectedPlan]);

    // Find closest available tier index when plan changes
    const validTierIndex = useMemo(() => {
        if (!selectedPlan?.pricingTiers) return 0;

        // If current tier index is valid for this plan, keep it
        if (state.selectedTierIndex < selectedPlan.pricingTiers.length) {
            return state.selectedTierIndex;
        }

        // Otherwise, try to find closest account size
        // Get the previously selected account size from any plan that has this tier index
        let currentSize: string | undefined;

        // First try to get from current plan
        if (selectedPlan.pricingTiers[state.selectedTierIndex]) {
            currentSize =
                selectedPlan.pricingTiers[state.selectedTierIndex].accountSize;
        } else {
            // If not available, find a plan that has this tier index to get the size
            for (const plan of programs) {
                if (plan.pricingTiers?.[state.selectedTierIndex]) {
                    currentSize =
                        plan.pricingTiers[state.selectedTierIndex].accountSize;
                    break;
                }
            }
        }

        if (!currentSize) {
            return selectedPlan.pricingTiers.length - 1; // Select largest available
        }

        // Convert account sizes to numbers for comparison (e.g., "$200K" -> 200000)
        const parseAccountSize = (size: string) => {
            const num = Number.parseInt(size.replace(/[$K]/g, ""), 10);
            return size.includes("K") ? num * 1000 : num;
        };

        const targetSize = parseAccountSize(currentSize);

        // Find the closest available size
        let closestIndex = 0;
        let smallestDiff = Number.POSITIVE_INFINITY;

        selectedPlan.pricingTiers.forEach((tier, index) => {
            const tierSize = parseAccountSize(tier.accountSize);
            const diff = Math.abs(tierSize - targetSize);
            if (diff < smallestDiff) {
                smallestDiff = diff;
                closestIndex = index;
            }
        });

        return closestIndex;
    }, [selectedPlan, state.selectedTierIndex, programs]);

    // Update state when validTierIndex changes
    useEffect(() => {
        if (validTierIndex !== state.selectedTierIndex) {
            setState((prev) => ({
                ...prev,
                selectedTierIndex: validTierIndex,
            }));
        }
    }, [validTierIndex, state.selectedTierIndex]);

    const handlePlanSelect = (plan: ProgramWithDiscounts) => {
        if (onPlanChange) {
            onPlanChange(plan);
        }
        setState((prev) => ({
            ...prev,
            selectedPlan: plan,
            selectedTierIndex: 0,
        }));
    };

    const handleTierSelect = (tierIndex: number) => {
        if (onTierChange) {
            onTierChange(tierIndex);
        }
        setState((prev) => ({
            ...prev,
            selectedTierIndex: tierIndex,
        }));
    };

    const handlePlatformSelect = (platformId: string) => {
        if (onPlatformChange) {
            onPlatformChange(platformId);
        }
        setState((prev) => ({
            ...prev,
            selectedPlatform: platformId,
        }));
    };

    // Get the selected tier for discount calculation
    const selectedTier = useMemo(() => {
        if (!selectedPlan?.pricingTiers) return null;
        const tierIndexToUse =
            sharedTierIndex !== undefined ? sharedTierIndex : validTierIndex;
        return selectedPlan.pricingTiers[tierIndexToUse] || null;
    }, [selectedPlan, sharedTierIndex, validTierIndex]);

    // Fetch discounted pricing dynamically
    const discountedPricing = useDiscountedPricing({
        program: selectedPlan,
        accountSize: selectedTier?.accountSize || null,
        enabled: showFeaturesOnly && !!selectedPlan && !!selectedTier,
    });

    // Render only features when showFeaturesOnly is true
    if (showFeaturesOnly) {
        return (
            <div>
                {selectedPlan && (
                    <div>
                        <div className="mb-4 font-semibold text-blue-400 text-sm uppercase tracking-wider">
                            Plan Features
                        </div>
                        <div className="space-y-3">
                            {/* Render features from Payload */}
                            {selectedPlan.features?.map((feature) => (
                                <div
                                    key={feature.key}
                                    className="flex items-center justify-between text-sm"
                                >
                                    <span className="text-white/60">
                                        {feature.label}
                                    </span>
                                    {feature.value === "true" ? (
                                        <Check className="h-4 w-4 text-blue-400" />
                                    ) : (
                                        <span
                                            className={cn(
                                                "font-medium",
                                                feature.emphasized
                                                    ? "bg-gradient-to-r from-blue-400 to-indigo-400 bg-clip-text text-transparent"
                                                    : "text-white/90",
                                            )}
                                        >
                                            {feature.value}
                                        </span>
                                    )}
                                </div>
                            ))}

                            {/* Consistency Score Section */}
                            {selectedPlan.consistencySection &&
                                Array.isArray(
                                    selectedPlan.consistencySection,
                                ) &&
                                selectedPlan.consistencySection.length > 0 && (
                                    <>
                                        <div className="mt-6 mb-3 font-semibold text-blue-400 text-sm uppercase tracking-wider">
                                            CONSISTENCY SCORE
                                        </div>
                                        {selectedPlan.consistencySection.map(
                                            (item, index) => (
                                                <div
                                                    key={`${item.label}-${index}`}
                                                    className="flex items-center justify-between text-sm"
                                                >
                                                    <span className="text-white/60">
                                                        {item.label}
                                                    </span>
                                                    <span className="font-medium text-white/90">
                                                        {item.value}
                                                    </span>
                                                </div>
                                            ),
                                        )}
                                        {/* New flags between Consistency Score and Fee */}
                                        {selectedPlan.hasResetFee && (
                                            <div className="flex items-center justify-between text-sm">
                                                <span className="text-white/60">
                                                    Reset Fee
                                                </span>
                                                {discountedPricing &&
                                                discountedPricing.discountAmount >
                                                    0 ? (
                                                    <span className="font-medium text-white/90">
                                                        {formatCurrency(
                                                            discountedPricing.discountedPrice,
                                                        )}
                                                    </span>
                                                ) : selectedTier &&
                                                  selectedPlan.discounts?.[
                                                      selectedTier.accountSize
                                                  ] ? (
                                                    <span className="font-medium text-white/90">
                                                        {formatCurrency(
                                                            selectedPlan
                                                                .discounts[
                                                                selectedTier
                                                                    .accountSize
                                                            ].discountedPrice,
                                                        )}
                                                    </span>
                                                ) : null}
                                            </div>
                                        )}
                                        {selectedPlan.hasActivationFeeValue &&
                                            typeof selectedPlan.activationFeeValue ===
                                                "number" && (
                                                <div className="flex items-center justify-between text-sm">
                                                    <span className="text-white/60">
                                                        Activation Fee
                                                    </span>
                                                    <span className="font-medium text-white/90">
                                                        {formatCurrency(
                                                            selectedPlan.activationFeeValue,
                                                        )}
                                                    </span>
                                                </div>
                                            )}
                                    </>
                                )}

                            {/* Fee - Dynamic based on selected tier and discounts (moved below Consistency Score) */}
                            {selectedTier && (
                                <div className="flex items-center justify-between text-sm">
                                    <span className="text-white/60">Fee</span>
                                    {discountedPricing &&
                                    discountedPricing.discountAmount > 0 ? (
                                        <div className="flex items-center gap-2">
                                            <span className="text-sm text-white/40 line-through">
                                                {formatCurrency(
                                                    discountedPricing.originalPrice,
                                                )}
                                            </span>
                                            <span className="bg-gradient-to-r from-blue-400 to-indigo-400 bg-clip-text font-medium text-transparent">
                                                {formatCurrency(
                                                    discountedPricing.discountedPrice,
                                                )}
                                            </span>
                                        </div>
                                    ) : selectedPlan.discounts?.[
                                          selectedTier.accountSize
                                      ] ? (
                                        <div className="flex items-center gap-2">
                                            <span className="text-sm text-white/40 line-through">
                                                {formatCurrency(
                                                    selectedPlan.discounts[
                                                        selectedTier.accountSize
                                                    ].originalPrice ??
                                                        selectedTier.price,
                                                )}
                                            </span>
                                            <span className="bg-gradient-to-r from-blue-400 to-indigo-400 bg-clip-text font-medium text-transparent">
                                                {formatCurrency(
                                                    selectedPlan.discounts[
                                                        selectedTier.accountSize
                                                    ].discountedPrice,
                                                )}
                                            </span>
                                        </div>
                                    ) : (
                                        <span className="bg-gradient-to-r from-blue-400 to-indigo-400 bg-clip-text font-medium text-transparent">
                                            {formatCurrency(selectedTier.price)}
                                        </span>
                                    )}
                                </div>
                            )}

                            {/* Activation Fee */}
                            {selectedPlan.activationFee && (
                                <div className="flex items-center justify-between text-sm">
                                    <span className="text-white/60">
                                        Activation Fee
                                    </span>
                                    <span className="font-medium text-white/90">
                                        {formatCurrency(
                                            selectedPlan.activationFee,
                                        )}
                                    </span>
                                </div>
                            )}
                        </div>
                    </div>
                )}
            </div>
        );
    }

    // Render selection interface when showFeaturesOnly is false
    return (
        <div className="space-y-8">
            {/* Plan Sub-tabs */}
            <div className="w-full">
                <div className="flex w-full rounded-md border border-white/10 bg-white/5 p-1 sm:flex-row">
                    {categoryPlans.map((plan) => (
                        <button
                            key={plan.id}
                            type="button"
                            onClick={() => handlePlanSelect(plan)}
                            className={cn(
                                "relative flex flex-1 items-center justify-center rounded px-4 py-2.5 font-semibold text-sm transition-all duration-300 sm:py-3 sm:text-base",
                                "whitespace-nowrap hover:text-white focus:outline-none",
                                selectedPlan?.id === plan.id
                                    ? "bg-gradient-to-br from-blue-600 to-indigo-500 text-white"
                                    : "text-white/60 hover:bg-white/5 hover:text-white/80",
                            )}
                        >
                            <span className="hidden sm:block">{plan.name}</span>
                            <span className="block sm:hidden">
                                {plan.mobileName}
                            </span>
                        </button>
                    ))}
                </div>
            </div>

            {/* Selection Interface */}
            {selectedPlan && (
                <div className="space-y-8">
                    {/* Account Sizes */}
                    <div>
                        <div className="mb-4 font-semibold text-blue-400 text-sm uppercase tracking-wider">
                            Account Size
                        </div>
                        <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
                            {selectedPlan.pricingTiers?.map((tier, index) => (
                                <button
                                    key={tier.accountSize}
                                    type="button"
                                    onClick={() => handleTierSelect(index)}
                                    className={cn(
                                        "rounded-lg border p-3 text-center transition-all duration-300",
                                        "hover:border-indigo-500/50 hover:bg-indigo-500/10",
                                        (sharedTierIndex || validTierIndex) ===
                                            index
                                            ? "border-blue-500 bg-indigo-500/10 ring-1 ring-blue-500/30"
                                            : "border-white/20",
                                    )}
                                >
                                    <div className="font-bold text-base text-white">
                                        {tier.accountSize}
                                    </div>
                                </button>
                            ))}
                        </div>
                    </div>

                    {/* Platform Selection */}
                    <div>
                        <div className="mb-4 font-semibold text-blue-400 text-sm uppercase tracking-wider">
                            Trading Platform
                        </div>
                        <div className="mb-4 flex items-center gap-2">
                            <AlertTriangleIcon className="h-4 w-4 text-white/60" />
                            <p className="text-sm text-white/60">
                                MetaTrader 5 and cTrader are not available for
                                USA residents.
                            </p>
                        </div>
                        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
                            {platforms.map((platform) => {
                                const isSelected =
                                    (sharedPlatform ||
                                        state.selectedPlatform) ===
                                    platform.slug;
                                const isRestricted = platform.isRestricted;

                                return (
                                    <button
                                        key={platform.slug}
                                        type="button"
                                        onClick={() =>
                                            !isRestricted &&
                                            handlePlatformSelect(platform.slug)
                                        }
                                        disabled={isRestricted}
                                        className={cn(
                                            "rounded-lg border p-3 text-center transition-all duration-300",
                                            "hover:border-indigo-500/50 hover:bg-indigo-500/10",
                                            isSelected
                                                ? "border-blue-500 bg-indigo-500/10 ring-1 ring-blue-500/30"
                                                : "border-white/20",
                                            isRestricted &&
                                                "pointer-events-none cursor-not-allowed border-white/10 bg-white/[0.06] opacity-60",
                                        )}
                                    >
                                        <div className="flex flex-col items-center gap-[6px]">
                                            <span className="font-medium text-sm text-white">
                                                {platform.name}
                                            </span>
                                            {isRestricted && (
                                                <span className="inline-flex items-center gap-[4px] rounded-full bg-white/10 px-2 py-[2px] text-white/70 text-xs">
                                                    <Lock className="h-3 w-3" />
                                                    <span>
                                                        {userCountryName
                                                            ? `Restricted in ${userCountryName}`
                                                            : userCountryCode
                                                              ? `Restricted in ${userCountryCode.toUpperCase()}`
                                                              : "Restricted"}
                                                    </span>
                                                </span>
                                            )}
                                        </div>
                                    </button>
                                );
                            })}
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
};
