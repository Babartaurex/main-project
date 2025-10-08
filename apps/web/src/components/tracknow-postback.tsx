"use client";

import Script from "next/script";
import { useEffect, useId } from "react";

interface TracknowPostbackProps {
    campaignId: string;
    amount: number;
    orderId: string;
    currency?: string;
    custom1?: string;
    sub1?: string;
    newCustomer?: number; // 1 for new customer, 0 otherwise
}

export function TracknowPostback({
    campaignId,
    amount,
    orderId,
    currency = "USD",
    custom1,
    sub1,
    newCustomer,
}: TracknowPostbackProps) {
    const scriptId = useId();

    useEffect(() => {
        // Ensure tracknow is available before calling postback
        if (window?.tracknow) {
            window.tracknow("postback", {
                namespace: "fundedtradermarkets",
                params: {
                    campaign_id: campaignId,
                    amount: amount,
                    order_id: orderId,
                    currency: currency,
                    ...(custom1 && { custom1 }),
                    ...(sub1 && { sub1 }),
                    ...(typeof newCustomer === "number" && {
                        new_customer: newCustomer,
                    }),
                },
            });
        }
    }, [campaignId, amount, orderId, currency, custom1, sub1, newCustomer]);

    return (
        <Script
            id={scriptId}
            strategy="afterInteractive"
            // biome-ignore lint/security/noDangerouslySetInnerHtml: Required for Tracknow tracking
            dangerouslySetInnerHTML={{
                __html: `
                    // Fallback: if tracknow is not loaded yet, queue the postback
                    if (typeof window.tracknow === 'undefined') {
                        window.tracknow = window.tracknow || function () {
                            (window.tracknow.q = window.tracknow.q || []).push(arguments);
                        };
                    }
                    
                    // Queue the postback call
                    tracknow("postback", {
                        namespace: "fundedtradermarkets",
                        params: {
                            campaign_id: "${campaignId}",
                            amount: ${amount},
                            order_id: "${orderId}",
                            currency: "${currency}"${custom1 ? `, custom1: "${custom1}"` : ""}${sub1 ? `, sub1: "${sub1}"` : ""}${typeof newCustomer === "number" ? `, new_customer: ${newCustomer}` : ""}
                        }
                    });
                `,
            }}
        />
    );
}

// Extend Window interface for TypeScript
declare global {
    interface Window {
        tracknow: (command: string, params?: Record<string, unknown>) => void;
    }
}
