export interface WooOrderLineItem {
    name: string;
    product_id: number;
    variation_id: number;
    total: string;
}

export interface WooOrderWebhookPayload {
    id: number;
    status: "completed" | string;
    currency: string;
    date_created: string;
    total: string;
    billing: {
        first_name: string;
        last_name: string;
        company?: string;
        address_1: string;
        address_2?: string;
        city: string;
        state: string;
        postcode: string;
        country: string;
        email: string;
        phone: string;
    };
    line_items: WooOrderLineItem[];
    fee_lines?: Array<{
        meta_data?: Array<{ id: number; key: string; value: string[] }>;
    }>;
}

export async function postAxceraWooWebhook(payload: WooOrderWebhookPayload) {
    const endpoint =
        process.env.AXCERA_WOO_WEBHOOK_URL ||
        "https://backoffice-api.a4zgrvg7o.app.axcera.io/api/hooks/woocommerce";

    console.log("posting to axcera", JSON.stringify(payload, null, 2));

    const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
    });

    if (!res.ok) {
        const text = await res.text().catch(() => "");
        throw new Error(
            `Axcera webhook failed (${res.status}): ${text || res.statusText}`,
        );
    }
}
