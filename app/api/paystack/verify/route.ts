import { NextResponse } from "next/server";

export async function GET(request: Request) {
  const secret = process.env.PAYSTACK_SECRET_KEY;
  if (!secret) return NextResponse.json({ error: "Payments are not configured." }, { status: 503 });
  const { searchParams } = new URL(request.url);
  const reference = searchParams.get("reference");
  if (!reference || !/^boleto_[a-f0-9]{32}$/.test(reference)) {
    return NextResponse.json({ error: "Invalid payment reference." }, { status: 400 });
  }

  try {
    const response = await fetch(`https://api.paystack.co/transaction/verify/${encodeURIComponent(reference)}`, {
      headers: { Authorization: `Bearer ${secret}` },
      cache: "no-store"
    });
    const result = await response.json();
    if (!response.ok || !result.status) {
      return NextResponse.json({ status: "failed", message: result.message || "Could not verify payment." }, { status: 502 });
    }
    const payment = result.data;
    const metadata = payment.metadata || {};
    const expectedAmounts: Record<number, number> = { 1:1500000, 2:2500000, 3:1000000, 4:500000, 5:1200000, 6:800000 };
    const eventId = Number(metadata.event_id);
    const quantity = Number(metadata.quantity);
    const expectedAmount = expectedAmounts[eventId] * quantity;

    if (payment.status !== "success" || payment.currency !== "NGN" ||
        !Number.isInteger(quantity) || quantity < 1 || quantity > 10 ||
        !expectedAmounts[eventId] || Number(payment.amount) !== expectedAmount) {
      return NextResponse.json({ status: "failed", message: "Payment could not be confirmed." }, { status: 402 });
    }

    return NextResponse.json({
      status: "success",
      reference: payment.reference,
      amount: payment.amount,
      currency: payment.currency,
      eventTitle: String(metadata.event_title || "Boleto event"),
      quantity
    });
  } catch {
    return NextResponse.json({ status: "failed", message: "Unable to verify payment right now." }, { status: 500 });
  }
}