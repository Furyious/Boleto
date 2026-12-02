import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json",
};

function reply(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: cors });
}

function adminClient() {
  const url = Deno.env.get("SUPABASE_URL");
  const legacy = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const keyMap = Deno.env.get("SUPABASE_SECRET_KEYS");
  const secret = legacy || (keyMap ? JSON.parse(keyMap).default : undefined);
  if (!url || !secret) throw new Error("Supabase server credentials are unavailable.");
  return createClient(url, secret, { auth: { persistSession: false, autoRefreshToken: false } });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return reply({ error: "Method not allowed." }, 405);

  const paystackSecret = Deno.env.get("PAYSTACK_SECRET_KEY");
  if (!paystackSecret) return reply({ error: "Payment processing is not configured." }, 503);

  try {
    const body = await req.json();
    const ticketTypeId = String(body.ticketTypeId || "");
    const email = String(body.email || "").trim().toLowerCase();
    const quantity = Number(body.quantity);

    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(ticketTypeId)
      || !Number.isInteger(quantity) || quantity < 1 || quantity > 10
      || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return reply({ error: "Enter a valid email and ticket quantity." }, 400);
    }

    const supabase = adminClient();
    const { data: order, error: orderError } = await supabase.rpc("create_ticket_order", {
      p_ticket_type_id: ticketTypeId,
      p_quantity: quantity,
      p_email: email,
    });
    if (orderError || !order) {
      return reply({ error: orderError?.message || "Could not reserve tickets." }, 409);
    }

    const siteUrl = Deno.env.get("BOLETO_SITE_URL")?.replace(/\/$/, "");
    const paystackBody: Record<string, unknown> = {
      email: order.email,
      amount: Number(order.amount_kobo),
      currency: "NGN",
      reference: order.reference,
      metadata: {
        order_id: order.order_id,
        order_reference: order.reference,
        event_title: order.event_title,
        quantity: order.quantity,
      },
    };
    if (siteUrl) paystackBody.callback_url = siteUrl + "/payment/verify";

    const paymentResponse = await fetch("https://api.paystack.co/transaction/initialize", {
      method: "POST",
      headers: { Authorization: `Bearer ${paystackSecret}`, "Content-Type": "application/json" },
      body: JSON.stringify(paystackBody),
    });
    const payment = await paymentResponse.json();

    if (!paymentResponse.ok || !payment.status || !payment.data?.authorization_url
      || payment.data.reference !== order.reference) {
      await supabase.rpc("cancel_ticket_order", { p_reference: order.reference });
      return reply({ error: payment.message || "Paystack could not start this payment." }, 502);
    }

    return reply({
      authorization_url: payment.data.authorization_url,
      reference: order.reference,
    });
  } catch (error) {
    console.error("Paystack initialization failed:", error);
    return reply({ error: "Unable to start checkout right now." }, 500);
  }
});
