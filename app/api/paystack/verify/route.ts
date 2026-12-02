import { NextResponse } from "next/server";

export async function GET(request: Request) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key) {
    return NextResponse.json({ status: "failed", message: "Payment verification is not configured." }, { status: 503 });
  }

  const reference = new URL(request.url).searchParams.get("reference") || "";
  if (!/^BOL-[A-F0-9]{24}$/.test(reference)) {
    return NextResponse.json({ status: "failed", message: "Invalid payment reference." }, { status: 400 });
  }

  try {
    const response = await fetch(`${url}/functions/v1/paystack-verify`, {
      method: "POST",
      headers: { apikey: key, "Content-Type": "application/json" },
      body: JSON.stringify({ reference }),
      cache: "no-store",
    });
    const data = await response.json();
    return NextResponse.json(data, { status: response.status });
  } catch {
    return NextResponse.json({ status: "failed", message: "Unable to verify payment right now." }, { status: 502 });
  }
}
