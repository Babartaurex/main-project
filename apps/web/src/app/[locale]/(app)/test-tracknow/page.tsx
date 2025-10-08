import { TracknowPostback } from "@/components/tracknow-postback";

export default function TestTracknowPage() {
    return (
        <div className="container mx-auto p-8">
            <h1 className="mb-4 font-bold text-2xl">Tracknow Tracking Test</h1>
            <p className="mb-4">
                This page demonstrates the Tracknow tracking implementation.
            </p>

            {/* Test postback tracking */}
            <TracknowPostback
                campaignId="1"
                amount={123.45}
                orderId="test_order_123"
                custom1="test_custom"
                sub1="test_sub"
            />

            <div className="mt-4 rounded bg-gray-100 p-4">
                <h2 className="mb-2 font-semibold">Test Parameters:</h2>
                <ul className="list-inside list-disc">
                    <li>Campaign ID: 1</li>
                    <li>Amount: $123.45</li>
                    <li>Order ID: test_order_123</li>
                    <li>Custom1: test_custom</li>
                    <li>Sub1: test_sub</li>
                </ul>
            </div>

            <div className="mt-4 rounded bg-blue-50 p-4">
                <h2 className="mb-2 font-semibold">How to Test:</h2>
                <ol className="list-inside list-decimal">
                    <li>Open browser developer tools</li>
                    <li>Go to Network tab</li>
                    <li>Refresh this page</li>
                    <li>Look for requests to tracknow.io</li>
                    <li>Check console for any Tracknow-related logs</li>
                </ol>
            </div>
        </div>
    );
}
