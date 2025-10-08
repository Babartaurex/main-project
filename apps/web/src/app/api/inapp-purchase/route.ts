import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { DEFAULT_LOCALE } from "@/lib/i18n/locales";

interface InAppPurchaseRequest {
    first_name: string;
    last_name: string;
    address_1?: string;
    phone?: string;
    email: string;
    client_id?: string;
    country?: string;
    town_city?: string;
    state?: string;
    postcode?: string;
    ip?: string;
}

export async function POST(request: NextRequest) {
    try {
        const body: InAppPurchaseRequest = await request.json();

        if (!body?.email) {
            return NextResponse.json(
                { error: "Missing required field: email" },
                { status: 400 },
            );
        }

        const origin = request.nextUrl.origin;
        const locale = DEFAULT_LOCALE || "en";

        // Build a URL that opens the in-app purchase flow
        // TraderArea can embed this in an iframe modal.
        const url = new URL(`${origin}/${locale}/inapp-purchase`);
        url.searchParams.set("embed", "1");

        // Pass through context that could be useful for prefill/analytics
        url.searchParams.set("email", body.email);
        if (body.first_name) url.searchParams.set("firstName", body.first_name);
        if (body.last_name) url.searchParams.set("lastName", body.last_name);
        if (body.client_id) url.searchParams.set("client_id", body.client_id);
        if (body.country) url.searchParams.set("country", body.country);
        if (body.address_1) url.searchParams.set("address", body.address_1);
        if (body.town_city) url.searchParams.set("city", body.town_city);
        if (body.phone) url.searchParams.set("phone", body.phone);
        if (body.state) url.searchParams.set("state", body.state);
        if (body.postcode) url.searchParams.set("postalCode", body.postcode);
        if (body.ip) url.searchParams.set("ip", body.ip);

        return NextResponse.json({ iframe_link: url.toString() });
    } catch (error) {
        console.error("Error in inapp-purchase API:", error);
        return NextResponse.json(
            { error: "Failed to generate Challenge UI URL" },
            { status: 500 },
        );
    }
}
