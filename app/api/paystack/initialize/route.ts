import { NextResponse } from "next/server";

// Checkout stays closed until inventory reservation, durable orders,
// idempotent Paystack webhooks and ticket issuance are deployed.
export async function POST() {
  return NextResponse.json(
    { error: "Ticket checkout is being connected. Please check back soon." },
    { status: 503 }
  );
}
