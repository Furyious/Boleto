import { NextResponse } from "next/server";
import { randomUUID } from "node:crypto";

const EVENTS: Record<number, { title: string; amountNaira: number }> = {
  1: { title: "The Lagos Social Weekend", amountNaira: 15000 },
  2: { title: "Afrobeats Live: The Experience", amountNaira: 25000 },
  3: { title: "Creative Minds Conference", amountNaira: 10000 },
  4: { title: "Taste of Lagos Food Fest", amountNaira: 5000 },
  5: { title: "Sunset Rooftop Sessions", amountNaira: 12000 },
  6: { title: "Run Lagos 10K", amountNaira: 8000 },
};

export async function POST(request: Request) {
  const secret = process.env.PAYSTACK_SECRET_KEY;
  if (!secret) return NextResponse.json({ error: "Payments are not configured yet." }, { status: 503 });
  if (secret.startsWith("sk_live_") && process.env.PAYSTACK_LIVE_ENABLED !== "true") {
    return NextResponse.json({ error: "Live payments are temporarily disabled until order storage and ticket delivery are ready." }, { status: 503 });
  }

  try {
    const body = await request.json();
    const eventId = Number(body.eventId);
    const quantity = Number(body.quantity);
    const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
    const event = EVENTS[eventId];

    if (!event || !Number.isInteger(quantity) || quantity < 1 || quantity > 10) {
      return NextResponse.json({ error: "Invalid event or ticket quantity." }, { status: 400 });
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return NextResponse.json({ error: "Enter a valid email address." }, { status: 400 });
    }

    const amount = event.amountNaira * quantity * 100;
    const reference = `boleto_${randomUUID().replace(/-/g, "")}`;
    const origin = new URL(request.url).origin;
    const callbackUrl = `${origin}/payment/verify`;

    const paystackResponse = await fetch("https://api.paystack.co/transaction/initialize", {
      method: "POST",
      headers: { Authorization: `Bearer ${secret}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        email,
        amount: String(amount),
        currency: "NGN",
        reference,
        callback_url: callbackUrl,
        metadata: {
          platform: "Boleto",
          event_id: eventId,
          event_title: event.title,
          quantity,
          custom_fields: [
            { display_name: "Event", variable_name: "event", value: event.title },
            { display_name: "Ticket quantity", variable_name: "ticket_quantity", value: String(quantity) }
          ]
        }
      }),
      cache: "no-store"
    });
    const result = await paystackResponse.json();
    if (!paystackResponse.ok || !result.status || !result.data?.authorization_url) {
      return NextResponse.json({ error: result.message || "Paystack could not initialize this payment." }, { status: 502 });
    }
    return NextResponse.json({
      authorization_url: result.data.authorization_url,
      reference: result.data.reference
    });
  } catch {
    return NextResponse.json({ error: "Unable to initialize payment. Please try again." }, { status: 500 });
  }
}