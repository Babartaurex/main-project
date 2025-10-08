import { CheckCircleIcon } from "lucide-react";
import Link from "next/link";
import { TracknowPostback } from "@/components/tracknow-postback";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { getPayloadClient } from "@/lib/payload";

interface SearchParams {
    gateway?: string;
    order_id?: string;
    amount?: string;
    campaign_id?: string;
    custom1?: string;
    sub1?: string;
}

export default async function OrderReceivedPage({
    searchParams,
}: {
    searchParams: Promise<SearchParams>;
}) {
    const params = await searchParams;

    // Extract order data from URL parameters for Tracknow tracking
    const orderId = params.order_id || `order_${Date.now()}`;
    const amount = params.amount ? Number.parseFloat(params.amount) : 0;
    const campaignId = params.campaign_id || "1";
    const custom1 = params.custom1;
    const sub1 = params.sub1;

    // Determine if this is a new customer based on prior purchases by email
    let newCustomer = 0;
    try {
        const payload = await getPayloadClient();

        // Find the purchase by orderNumber first (fallback to id-style numeric)
        const purchaseRes = await payload.find({
            collection: "purchases",
            where: { orderNumber: { equals: orderId } },
            limit: 1,
        });
        const purchase = purchaseRes.docs?.[0];

        const customerEmail = (
            purchase as unknown as { customerEmail?: string }
        )?.customerEmail;
        if (customerEmail) {
            // Count prior purchases for the same email, excluding current order
            const priorRes = await payload.find({
                collection: "purchases",
                where: {
                    and: [
                        { customerEmail: { equals: customerEmail } },
                        { orderNumber: { not_equals: orderId } },
                        // Only consider purchases that aren't failed (treat completed/refunded as returning)
                        {
                            status: {
                                in: ["pending", "completed", "refunded"],
                            },
                        },
                    ],
                },
                limit: 1,
            });

            // If no prior purchases found, mark as new customer
            newCustomer = priorRes.totalDocs && priorRes.totalDocs > 0 ? 0 : 1;
        }
    } catch {
        // On any lookup error, default to not marking as new (0)
        newCustomer = 0;
    }
    return (
        <>
            {/* Tracknow postback tracking */}
            {amount > 0 && (
                <TracknowPostback
                    campaignId={campaignId}
                    amount={amount}
                    orderId={orderId}
                    custom1={custom1}
                    sub1={sub1}
                    newCustomer={newCustomer}
                />
            )}

            <div className="relative mx-auto max-w-2xl space-y-12 px-4 py-16 sm:px-6 lg:px-8">
                <Card
                    className="!bg-none border-white/10 py-6"
                    wrapperClassName="border border-white/10"
                >
                    <CardHeader className="text-center">
                        <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-full bg-green-500/20">
                            <CheckCircleIcon className="h-8 w-8 text-green-400" />
                        </div>
                        <CardTitle className="text-2xl text-white/90">
                            Payment Successful!
                        </CardTitle>
                    </CardHeader>
                    <CardContent className="space-y-6 text-center">
                        <div className="space-y-2 text-balance">
                            <p className="text-white/70">
                                Thank you for your purchase. Your payment has
                                been processed successfully.
                            </p>
                            <p className="text-sm text-white/50">
                                You will receive a confirmation email shortly
                                with your account details and next steps.
                            </p>
                        </div>
                        <div className="flex gap-4 pt-4">
                            <Button
                                asChild
                                className="flex-1 font-bold"
                                size="lg"
                            >
                                <Link
                                    href="https://dash.fundedtradermarkets.com"
                                    target="_blank"
                                    rel="noopener noreferrer"
                                >
                                    Go to Dashboard
                                </Link>
                            </Button>
                            <Button
                                asChild
                                variant="outline"
                                className="flex-1"
                                size="lg"
                            >
                                <Link href="/">Back to Home</Link>
                            </Button>
                        </div>
                    </CardContent>
                </Card>
            </div>
        </>
    );
}
