import { getPayloadClient } from "@/lib/payload";

// Temporary in-memory counter for immediate functionality
let memoryCounter = 99999;

/**
 * Simple incremental order number using in-memory counter
 * Use this if database-based generation has issues
 */
export function generateSimpleIncrementalOrderNumber(): string {
    memoryCounter += 1;
    return memoryCounter.toString();
}

/**
 * Generates an incremental order number starting from 100000
 * Finds the highest existing order number and returns the next available one
 * Ensures no duplicate order numbers by checking for existing entries
 * Includes retry logic to handle race conditions
 */
export async function generateIncrementalOrderNumber(): Promise<string> {
    const payload = await getPayloadClient();
    const startingNumber = 100000;
    const maxRetries = 10;

    try {
        for (let attempt = 0; attempt < maxRetries; attempt++) {
            // First, try to count purchases to check if DB is empty
            let totalPurchases = 0;
            try {
                const count = await payload.count({
                    collection: "purchases",
                });
                totalPurchases = count.totalDocs;
            } catch {
                console.log("Could not count purchases, assuming empty");
            }

            // Calculate candidate number
            let candidateNumber: number;

            if (totalPurchases === 0) {
                candidateNumber = startingNumber;
            } else {
                // Find the highest numeric order number
                const highestOrder = await payload.find({
                    collection: "purchases",
                    where: {
                        orderNumber: {
                            exists: true,
                        },
                    },
                    sort: "-orderNumber",
                    limit: 100,
                });

                let highestNumber = startingNumber - 1;

                // Find the highest numeric order number
                for (const purchase of highestOrder.docs) {
                    if (
                        purchase.orderNumber &&
                        /^\d+$/.test(purchase.orderNumber)
                    ) {
                        const num = Number.parseInt(purchase.orderNumber, 10);
                        if (num > highestNumber) {
                            highestNumber = num;
                        }
                    }
                }

                candidateNumber = highestNumber + 1;
            }

            // Add attempt offset to handle concurrent requests
            const orderNumber = (candidateNumber + attempt).toString();

            // Verify this number doesn't already exist
            const existing = await payload.find({
                collection: "purchases",
                where: {
                    orderNumber: {
                        equals: orderNumber,
                    },
                },
                limit: 1,
            });

            if (existing.docs.length === 0) {
                console.log(
                    `Generated unique order number: ${orderNumber} (attempt ${attempt + 1})`,
                );
                return orderNumber;
            }

            console.log(
                `Order number ${orderNumber} already exists, retrying... (attempt ${attempt + 1})`,
            );

            // Small delay to reduce contention
            await new Promise((resolve) =>
                setTimeout(resolve, 10 * (attempt + 1)),
            );
        }

        // If we exhausted retries, fall back to timestamp
        console.warn(
            "Could not generate unique incremental order number after retries, falling back to timestamp",
        );
        return generateTimestampOrderNumber();
    } catch (error) {
        console.error("Error in generateIncrementalOrderNumber:", error);
        // Fallback to timestamp-based generation if any error occurs
        return generateTimestampOrderNumber();
    }
}

/**
 * Legacy function to generate timestamp-based order numbers
 * Kept for backward compatibility and fallback scenarios
 */
export function generateTimestampOrderNumber(): string {
    const padToTwo = (value: number) => value.toString().padStart(2, "0");
    const now = new Date();
    const yy = padToTwo(now.getUTCFullYear() % 100);
    const mm = padToTwo(now.getUTCMonth() + 1);
    const dd = padToTwo(now.getUTCDate());
    const hh = padToTwo(now.getUTCHours());
    const ss = padToTwo(now.getUTCSeconds());
    const random = padToTwo(Math.floor(Math.random() * 100));

    return `${yy}${mm}${dd}${hh}${ss}${random}`;
}
