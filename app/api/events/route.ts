import { NextResponse } from "next/server";

type SupabaseEvent = {
  id: string;
  title: string;
  category: string;
  starts_at: string;
  venue_name: string;
  city: string;
  ticket_types: Array<{
    id: string;
    name: string;
    price_kobo: number;
    quantity_total: number;
    quantity_sold: number;
    quantity_reserved: number;
  }>;
};

const symbols: Record<string, string> = {
  Music: "🎤", Social: "☀️", Business: "💡", Food: "🍜", Lifestyle: "🌇", Sports: "🏃"
};
const tones = [
  "linear-gradient(135deg,#ffb56b,#ef6b4a)",
  "linear-gradient(135deg,#8c66d9,#382a79)",
  "linear-gradient(135deg,#4fb5a0,#176b72)",
  "linear-gradient(135deg,#f5a64b,#d34b37)",
  "linear-gradient(135deg,#ee8b9b,#804a9d)",
  "linear-gradient(135deg,#8bc56b,#277b5b)"
];

export async function GET() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key) {
    return NextResponse.json({ error: "Supabase is not configured. Add the project URL and publishable key to the deployment environment." }, { status: 503 });
  }

  try {
    const endpoint = new URL("/rest/v1/events", url);
    endpoint.search = new URLSearchParams({
      select: "id,title,category,starts_at,venue_name,city,ticket_types(id,name,price_kobo,quantity_total,quantity_sold,quantity_reserved)",
      status: "eq.published",
      order: "starts_at.asc"
    }).toString();
    const response = await fetch(endpoint, {
      headers: { apikey: key },
      cache: "no-store"
    });
    if (!response.ok) {
      return NextResponse.json({ error: "Unable to load events right now." }, { status: 502 });
    }
    const rows = await response.json() as SupabaseEvent[];
    const events = rows.map((event, index) => {
      const available = event.ticket_types.filter(ticket => ticket.quantity_total > ticket.quantity_sold + ticket.quantity_reserved);
      const lowest = available.reduce<(typeof available)[number] | null>((min, ticket) =>
        min === null || ticket.price_kobo < min.price_kobo ? ticket : min, null);
      const date = new Date(event.starts_at);
      return {
        id: event.id,
        ticketTypeId: lowest?.id || null,
        title: event.title,
        category: event.category,
        day: new Intl.DateTimeFormat("en-NG", { day: "2-digit" }).format(date),
        month: new Intl.DateTimeFormat("en-NG", { month: "short" }).format(date).toUpperCase(),
        date: new Intl.DateTimeFormat("en-NG", { weekday: "long", month: "long", day: "numeric", hour: "numeric", minute: "2-digit" }).format(date),
        place: [event.venue_name, event.city].filter(Boolean).join(", "),
        price: lowest === null ? "Sold out" : new Intl.NumberFormat("en-NG", { style: "currency", currency: "NGN", maximumFractionDigits: 0 }).format(lowest.price_kobo / 100),
        amount: lowest === null ? 0 : Math.round(lowest.price_kobo / 100),
        symbol: symbols[event.category] || "🎟️",
        tone: tones[index % tones.length],
        tag: available.length ? "Available" : "Sold out"
      };
    });
    return NextResponse.json({ events });
  } catch {
    return NextResponse.json({ error: "Unable to load events right now." }, { status: 500 });
  }
}
