export {};

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json",
};

function reply(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: cors });
}

function dbConfig() {
  const url = Deno.env.get("SUPABASE_URL");
  const keys = Deno.env.get("SUPABASE_SECRET_KEYS");
  const secret = keys ? JSON.parse(keys).default : Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !secret) throw new Error("Supabase server credentials are unavailable.");
  return { url: url.endsWith("/") ? url.slice(0, -1) : url, secret };
}

async function dbRequest(path: string, init: RequestInit = {}) {
  const { url, secret } = dbConfig();
  const headers = new Headers(init.headers);
  headers.set("apikey", secret);
  headers.set("Content-Type", "application/json");
  // Supabase secret API keys are sent only as apikey, never as a Bearer JWT.
  return fetch(url + path, { ...init, headers, cache: "no-store" });
}


Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return reply({ error: "Method not allowed." }, 405);

  const paystackSecret = Deno.env.get("PAYSTACK_SECRET_KEY");
  if (!paystackSecret) return reply({ error: "Payment processing is not configured." }, 503);
  if (paystackSecret.startsWith("sk_live_") && Deno.env.get("PAYSTACK_LIVE_ENABLED") !== "true") {
    return reply({ error: "Live payments are disabled until Boleto completes its launch checks." }, 503);
  }

  let reservedReference: string | null = null;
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

    const orderResponse = await dbRequest("/rest/v1/rpc/create_ticket_order", {
      method: "POST", body: JSON.stringify({ p_ticket_type_id: ticketTypeId, p_quantity: quantity, p_email: email }),
    });
    const order = await orderResponse.json();
    if (!orderResponse.ok || !order) {
      return reply({ error: order?.message || "Could not reserve tickets." }, 409);
    }

    reservedReference = String(order.reference);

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
      await dbRequest("/rest/v1/rpc/cancel_ticket_order", {
        method: "POST", body: JSON.stringify({ p_reference: order.reference }),
      });
      reservedReference = null;
      return reply({ error: payment.message || "Paystack could not start this payment." }, 502);
    }

    return reply({
      authorization_url: payment.data.authorization_url,
      reference: order.reference,
    });
  } catch (error) {
    if (reservedReference) {
      try {
        await dbRequest("/rest/v1/rpc/cancel_ticket_order", {
          method: "POST", body: JSON.stringify({ p_reference: reservedReference }),
        });
      } catch (releaseError) {
        console.error("Could not release checkout reservation:", releaseError);
      }
    }
    console.error("Paystack initialization failed:", error);
    return reply({ error: "Unable to start checkout right now." }, 500);
  }
});
