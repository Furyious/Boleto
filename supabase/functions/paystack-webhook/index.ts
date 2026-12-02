function dbConfig() {
  const url = Deno.env.get("SUPABASE_URL");
  const keys = Deno.env.get("SUPABASE_SECRET_KEYS");
  const secret = keys ? JSON.parse(keys).default : Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !secret) throw new Error("Supabase server credentials are unavailable.");
  return { url: url.replace(/\/$/, ""), secret };
}

async function dbRequest(path: string, init: RequestInit = {}) {
  const { url, secret } = dbConfig();
  const headers = new Headers(init.headers);
  headers.set("apikey", secret);
  headers.set("Content-Type", "application/json");
  return fetch(url + path, { ...init, headers, cache: "no-store" });
}

function safeEqual(a: string, b: string) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

async function hmacHex(secret: string, message: Uint8Array) {
  const key = await crypto.subtle.importKey(
    "raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-512" }, false, ["sign"],
  );
  const signature = await crypto.subtle.sign("HMAC", key, message);
  return Array.from(new Uint8Array(signature), (b) => b.toString(16).padStart(2, "0")).join("");
}

async function validSignature(req: Request, raw: Uint8Array, secret: string) {
  const modern = req.headers.get("paystack-signature");
  const webhookSecret = Deno.env.get("PAYSTACK_WEBHOOK_SECRET");
  if (modern && webhookSecret) {
    const fields = modern.split(",").map((part) => part.trim());
    const timestamp = fields.find((field) => field.startsWith("t="))?.slice(2);
    const signatures = fields.filter((field) => field.startsWith("v1=")).map((field) => field.slice(3));
    const seconds = Number(timestamp);
    if (!timestamp || !Number.isFinite(seconds) || Math.abs(Date.now() / 1000 - seconds) > 300) return false;
    const prefix = new TextEncoder().encode(timestamp + ".");
    const signed = new Uint8Array(prefix.length + raw.length);
    signed.set(prefix);
    signed.set(raw, prefix.length);
    const expected = await hmacHex(webhookSecret, signed);
    return signatures.some((entry) => {
      const signature = entry.split(":").at(-1) || "";
      return /^[a-f0-9]{128}$/i.test(signature) && safeEqual(expected, signature.toLowerCase());
    });
  }

  const legacy = req.headers.get("x-paystack-signature");
  if (!legacy || !/^[a-f0-9]{128}$/i.test(legacy)) return false;
  return safeEqual(await hmacHex(secret, raw), legacy.toLowerCase());
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return new Response("Method not allowed", { status: 405 });
  const secret = Deno.env.get("PAYSTACK_SECRET_KEY");
  if (!secret) return new Response("Webhook not configured", { status: 503 });
  if (secret.startsWith("sk_live_") && Deno.env.get("PAYSTACK_LIVE_ENABLED") !== "true") {
    return new Response("Live payments are disabled", { status: 503 });
  }

  const raw = new Uint8Array(await req.arrayBuffer());
  if (!await validSignature(req, raw, secret)) return new Response("Invalid signature", { status: 401 });

  try {
    const event = JSON.parse(new TextDecoder().decode(raw));
    if (event.event !== "charge.success") return new Response("OK", { status: 200 });

    const reference = String(event.data?.reference || "");
    if (!/^BOL-[A-F0-9]{24}$/.test(reference)) return new Response("OK", { status: 200 });

    const verified = await fetch(`https://api.paystack.co/transaction/verify/${encodeURIComponent(reference)}`, {
      headers: { Authorization: `Bearer ${secret}` },
    });
    const result = await verified.json();
    const payment = result.data;
    if (!verified.ok || !result.status || payment?.status !== "success"
      || payment.reference !== reference || payment.currency !== "NGN") {
      return new Response("Payment not verified", { status: 400 });
    }

    const orderUrl = new URL(dbConfig().url + "/rest/v1/orders");
    orderUrl.search = new URLSearchParams({ select: "total_kobo,buyer_email", reference: "eq." + reference, limit: "1" }).toString();
    const orderResponse = await dbRequest(orderUrl.pathname + orderUrl.search);
    const orders = await orderResponse.json();
    const order = orders?.[0];
    if (!orderResponse.ok || !order || Number(payment.amount) !== Number(order.total_kobo)
      || String(payment.customer?.email || "").toLowerCase() !== String(order.buyer_email).toLowerCase()) {
      return new Response("Order/payment mismatch", { status: 400 });
    }

    const fulfillmentResponse = await dbRequest("/rest/v1/rpc/fulfill_paystack_order", {
      method: "POST",
      body: JSON.stringify({
        p_reference: reference,
        p_transaction_id: String(payment.id),
        p_payload: { transaction_id: String(payment.id), channel: payment.channel, paid_at: payment.paid_at, amount: payment.amount, currency: payment.currency },
      }),
    });
    if (!fulfillmentResponse.ok) {
      console.error("Webhook fulfillment failed:", await fulfillmentResponse.text());
      return new Response("Fulfillment failed", { status: 500 });
    }
    return new Response("OK", { status: 200 });
  } catch (error) {
    console.error("Webhook processing failed:", error);
    return new Response("Webhook processing failed", { status: 500 });
  }
});
