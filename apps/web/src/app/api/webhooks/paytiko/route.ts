import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { getPayloadClient } from "@/lib/payload";
import {
    mapPaytikoStatusToInternal,
    verifyWebhookSignature,
} from "@/lib/paytiko";

interface PaytikoWebhookPayload {
    Action: string;
    ActionId: string;
    OrderId: string;
    AccountId: string;
    AccountDetails?: Record<string, unknown>;
    TransactionType?: string; // PayIn / PayOut / Refund
    TransactionStatus:
        | "Success"
        | "Rejected"
        | "Failed"
        | "SubscriptionCancelled";
    InitialAmount?: number;
    Currency?: string;
    TransactionId?: number;
    ExternalTransactionId?: string;
    PaymentProcessor?: string;
    DeclineReasonText?: string | null;
    CardType?: string;
    LastCcDigits?: string;
    CascadingInfo?: unknown;
    IssueDate?: string;
    InternalPspId?: string;
    MaskedPan?: string;
    Signature: string;
}

export async function POST(request: NextRequest) {
    try {
        const bodyText = await request.text();
        const payloadJson: PaytikoWebhookPayload = JSON.parse(bodyText);

        const orderId = String(payloadJson.OrderId || "").trim();
        const signature =
            payloadJson.Signature || request.headers.get("x-paytiko-signature");

        if (!orderId || !signature) {
            return NextResponse.json(
                { error: "Missing orderId or signature" },
                { status: 400 },
            );
        }

        const merchantSecret = process.env.PAYTIKO_MERCHANT_SECRET || "";
        const valid = verifyWebhookSignature(
            orderId,
            signature,
            merchantSecret,
        );
        if (!valid) {
            return NextResponse.json(
                { error: "Invalid signature" },
                { status: 401 },
            );
        }

        const payload = await getPayloadClient();

        // Find purchase by orderNumber first, fallback to id numeric
        const purchases = await payload.find({
            collection: "purchases",
            where: {
                orderNumber: { equals: orderId },
            },
            limit: 1,
        });

        const purchase = purchases.docs[0];
        if (!purchase) {
            // try by numeric id
            try {
                const byId = await payload.findByID({
                    collection: "purchases",
                    id: Number(orderId),
                });
                if (!byId) {
                    return NextResponse.json({ received: true });
                }
            } catch {
                return NextResponse.json({ received: true });
            }
        }

        const nextStatus = mapPaytikoStatusToInternal(
            payloadJson.TransactionStatus,
        );

        const updateData: Record<string, unknown> = {
            status: nextStatus,
            paymentMethod: "paytiko",
            transactionId: String(
                payloadJson.ExternalTransactionId ||
                    payloadJson.TransactionId ||
                    "",
            ),
            metadata: {
                ...(purchase?.metadata as object),
                paytiko: {
                    transactionType: payloadJson.TransactionType,
                    transactionStatus: payloadJson.TransactionStatus,
                    initialAmount: payloadJson.InitialAmount,
                    currency: payloadJson.Currency,
                    transactionId: payloadJson.TransactionId,
                    externalTransactionId: payloadJson.ExternalTransactionId,
                    paymentProcessor: payloadJson.PaymentProcessor,
                    declineReason: payloadJson.DeclineReasonText,
                    cardType: payloadJson.CardType,
                    lastCcDigits: payloadJson.LastCcDigits,
                    internalPspId: payloadJson.InternalPspId,
                    maskedPan: payloadJson.MaskedPan,
                    issueDate: payloadJson.IssueDate,
                    cascadingInfo: payloadJson.CascadingInfo,
                    webhookProcessedAt: new Date().toISOString(),
                },
            },
        };

        if (purchase) {
            await payload.update({
                collection: "purchases",
                id: purchase.id,
                data: updateData,
            });
        }

        return NextResponse.json({ received: true });
    } catch (error) {
        console.error("Error processing Paytiko webhook:", error);
        return NextResponse.json(
            { error: "Webhook processing failed" },
            { status: 500 },
        );
    }
}
