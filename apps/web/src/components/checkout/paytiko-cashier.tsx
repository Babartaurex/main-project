"use client";

import { useEffect, useId, useRef } from "react";
import { getCashierScriptSrc } from "@/lib/paytiko-client";

declare global {
    interface Window {
        PaytikoSdk?: {
            cashier: {
                invoke: (options: {
                    environment?: "UAT" | "PRODUCTION";
                    orderId: string;
                    sessionToken: string;
                    iframeContainerSelector?: string;
                    displayMode?: string;
                    locale?: string;
                    lockCardHolderName?: boolean;
                    creditCardOnly?: boolean;
                    fixedPaymentProcessorId?: number;
                    autoGenerateOrder?: boolean;
                }) => void;
            };
        };
        PAYTIKO_CASHIER_DISPLAY_MODE?: {
            REDIRECT?: "REDIRECT" | "IFRAME";
            IFRAME?: "IFRAME";
        };
    }
}

interface PaytikoCashierProps {
    orderId: string;
    cashierSessionToken: string;
    locale?: string; // e.g. 'en-US'
    onStatus?: (status: string, payload?: unknown) => void;
}

export function PaytikoCashier({
    orderId,
    cashierSessionToken,
    locale = "en-US",
    onStatus,
}: PaytikoCashierProps) {
    const containerRef = useRef<HTMLDivElement | null>(null);
    const iframeId = useId();

    useEffect(() => {
        let mounted = true;
        const script = document.createElement("script");
        const publicCoreUrl = process.env.NEXT_PUBLIC_PAYTIKO_CORE_URL;
        script.src = getCashierScriptSrc(publicCoreUrl);
        script.async = true;
        script.onload = () => {
            if (!mounted) return;
            const environment =
                process.env.NEXT_PUBLIC_PAYTIKO_ENV === "UAT"
                    ? "UAT"
                    : "PRODUCTION";
            const redirectMode =
                window.PAYTIKO_CASHIER_DISPLAY_MODE?.REDIRECT || "REDIRECT";
            type CashierOptions = {
                environment?: "UAT" | "PRODUCTION";
                orderId: string;
                sessionToken: string;
                iframeContainerSelector?: string;
                displayMode?: string;
                locale?: string;
                lockCardHolderName?: boolean;
                creditCardOnly?: boolean;
                fixedPaymentProcessorId?: number;
                autoGenerateOrder?: boolean;
            };
            const options: CashierOptions = {
                environment,
                orderId,
                sessionToken: cashierSessionToken,
                displayMode: redirectMode,
                locale,
            };
            // Only include iframe container when using IFRAME mode
            if (redirectMode === "IFRAME") {
                options.iframeContainerSelector = `#${iframeId}`;
            }
            window.PaytikoSdk?.cashier.invoke(options);
        };
        document.body.appendChild(script);

        const handler = (ev: Event) => {
            const custom = ev as CustomEvent<unknown>;
            const detail = (custom as CustomEvent<unknown>).detail as
                | Record<string, unknown>
                | undefined;
            const status =
                typeof detail?.status === "string"
                    ? (detail.status as string)
                    : undefined;
            if (typeof status === "string") {
                onStatus?.(status, detail);
            }
        };
        document.addEventListener?.(
            "paytiko.status-raise",
            handler as unknown as EventListener,
        );

        return () => {
            mounted = false;
            document.removeEventListener?.(
                "paytiko.status-raise",
                handler as unknown as EventListener,
            );
            try {
                document.body.removeChild(script);
            } catch {}
        };
    }, [orderId, cashierSessionToken, locale, onStatus, iframeId]);

    return <div id={iframeId} ref={containerRef} className="w-full" />;
}

export default PaytikoCashier;
