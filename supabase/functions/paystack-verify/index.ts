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
  return fetch(url + path, { ...init, headers, cache: "no-store" });
}

async function verifyAndFulfill(reference: string) {
  const secret = Deno.env.get("PAYSTACK_SECRET_KEY");
  if (!secret) throw new Error("Payment processing is not configured.");
  if (secret.startsWith("sk_live_") && Deno.env.get("PAYSTACK_LIVE_ENABLED") !== "true") {
    throw new Error("Live payments are disabled until Boleto completes its launch checks.");
  }
  const orderUrl = new URL(dbConfig().url + "/rest/v1/orders");
  orderUrl.search = new URLSearchParams({
    select: "id,reference,buyer_email,total_kobo,status,order_items(event_title_snapshot,quantity)",
    reference: "eq." + reference,
    limit: "1",
  }).toString();
  const orderResponse = await dbRequest(orderUrl.pathname + orderUrl.search);
  const orders = await orderResponse.json();
  const order = orders?.[0];
  if (!orderResponse.ok || !order) return { error: "Order not found.", status: 404 };

  const response = await fetch(`https://api.paystack.co/transaction/verify/${encodeURIComponent(reference)}`, {
    headers: { Authorization: `Bearer ${secret}` },
    cache: "no-store",
  });
  const result = await response.json();
  const payment = result.data;

  if (!response.ok || !result.status || payment?.status !== "success"
    || payment.reference !== reference || payment.currency !== "NGN"
    || Number(payment.amount) !== Number(order.total_kobo)
    || String(payment.customer?.email || "").toLowerCase() !== String(order.buyer_email).toLowerCase()) {
    return { error: "Payment has not been confirmed for this order.", status: 402 };
  }

  const fulfillmentResponse = await dbRequest("/rest/v1/rpc/fulfill_paystack_order", {
    method: "POST",
    body: JSON.stringify({
      p_reference: reference,
      p_transaction_id: String(payment.id),
      p_payload: { transaction_id: String(payment.id), channel: payment.channel, paid_at: payment.paid_at, currency: payment.currency, amount: payment.amount },
    }),
  });
  const fulfillment = await fulfillmentResponse.json();
  if (!fulfillmentResponse.ok) {
    console.error("Order fulfillment failed:", fulfillment);
    return { error: "Payment was confirmed but ticket fulfillment needs support review.", status: 500 };
  }
  if (fulfillment?.status === "paid_unfulfilled") {
    return { error: fulfillment.message, status: 409 };
  }

  // Return ticket access only after Paystack verification and successful/idempotent fulfillment.
  const ticketsUrl = new URL(dbConfig().url + "/rest/v1/tickets");
  ticketsUrl.search = new URLSearchParams({
    select: "qr_token,status",
    order_item_id: "eq." + order.order_items?.[0]?.id,
    order: "created_at.asc",
  }).toString();
  // Resolve the order item id from the verified order in a separate narrow query.
  const itemUrl = new URL(dbConfig().url + "/rest/v1/order_items");
  itemUrl.search = new URLSearchParams({ select: "id", order_id: "eq." + order.id, limit: "1" }).toString();
  const itemResponse = await dbRequest(itemUrl.pathname + itemUrl.search);
  const items = await itemResponse.json();
  if (!itemResponse.ok || !items?.[0]?.id) {
    return { error: "Payment confirmed, but ticket access needs support review.", status: 500 };
  }
  ticketsUrl.searchParams.set("order_item_id", "eq." + items[0].id);
  const ticketsResponse = await dbRequest(ticketsUrl.pathname + ticketsUrl.search);
  const tickets = await ticketsResponse.json();
  if (!ticketsResponse.ok || !Array.isArray(tickets) || tickets.length !== Number(order.order_items?.[0]?.quantity || 0)) {
    return { error: "Payment confirmed, but ticket access needs support review.", status: 500 };
  }

  return {
    status: "success",
    reference,
    amount: Number(payment.amount),
    currency: "NGN",
    eventTitle: order.order_items?.[0]?.event_title_snapshot || "Boleto event",
    quantity: Number(order.order_items?.[0]?.quantity || 0),
    tickets: tickets.map((ticket: { qr_token: string; status: string }) => ({
      code: ticket.qr_token,
      status: ticket.status,
    })),
  };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return reply({ error: "Method not allowed." }, 405);
  try {
    const body = await req.json();
    const reference = String(body.reference || "");
    if (!/^BOL-[A-F0-9]{24}$/.test(reference)) return reply({ error: "Invalid payment reference." }, 400);
    const result = await verifyAndFulfill(reference);
    return result.error ? reply({ status: "failed", message: result.error }, result.status) : reply(result);
  } catch (error) {
    console.error("Paystack verification failed:", error);
    return reply({ status: "failed", message: "Unable to verify payment right now." }, 500);
  }
});
