"use client";

import { useEffect, useMemo, useState } from "react";
import { ArrowRight, CalendarDays, MapPin, Search, X, LoaderCircle, Ticket } from "lucide-react";

type EventCard = {
  id: string;
  title: string;
  category: string;
  day: string;
  month: string;
  date: string;
  place: string;
  price: string;
  amount: number;
  symbol: string;
  tone: string;
  tag: string;
};

const categoryIcons: Record<string, string> = {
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
const categories = ["All events","Music","Social","Business","Food","Lifestyle"];

export default function Home() {
  const [events,setEvents] = useState<EventCard[]>([]);
  const [loadingEvents,setLoadingEvents] = useState(true);
  const [eventsError,setEventsError] = useState("");
  const [active,setActive] = useState("All events");
  const [query,setQuery] = useState("");
  const [selected,setSelected] = useState<(typeof events)[number] | null>(null);
  const [email,setEmail] = useState("");
  const [quantity,setQuantity] = useState(1);
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState("");
  useEffect(() => {
    let cancelled = false;
    fetch("/api/events", { cache: "no-store" })
      .then(async response => {
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || "Could not load events.");
        return data.events as EventCard[];
      })
      .then(data => { if (!cancelled) setEvents(data); })
      .catch(error => { if (!cancelled) setEventsError(error instanceof Error ? error.message : "Could not load events."); })
      .finally(() => { if (!cancelled) setLoadingEvents(false); });
    return () => { cancelled = true; };
  }, []);
  const categories = useMemo(() => ["All events", ...Array.from(new Set(events.map(event => event.category)))], [events]);
  const filtered = useMemo(() => events.filter(e => (active === "All events" || e.category === active) && (e.title+" "+e.place+" "+e.category).toLowerCase().includes(query.toLowerCase())),[events,active,query]);

  async function checkout(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!selected) return;
    setBusy(true); setError("");
    try {
      const response = await fetch("/api/paystack/initialize", {
        method:"POST", headers:{"Content-Type":"application/json"},
        body:JSON.stringify({eventId:selected.id,email,quantity})
      });
      const data = await response.json();
      if (!response.ok || !data.authorization_url) throw new Error(data.error || "Unable to start payment. Please try again.");
      window.location.assign(data.authorization_url);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong.");
      setBusy(false);
    }
  }

  return <main>
    <header className="topbar"><div className="container" style={{display:"flex",alignItems:"center",width:"min(1160px,calc(100% - 48px))"}}>
      <a className="logo" href="#">boleto<span>.</span></a>
      <nav className="navlinks"><a href="#events">Explore events</a><a href="#how">How it works</a><a href="#organizers">For organizers</a></nav>
      <div className="nav-actions"><button className="btn btn-light" onClick={()=>document.getElementById("events")?.scrollIntoView({behavior:"smooth"})}>Find tickets</button><button className="btn btn-dark" onClick={()=>document.getElementById("organizers")?.scrollIntoView({behavior:"smooth"})}>Create an event</button></div>
    </div></header>

    <section className="hero"><div className="container hero-grid">
      <div><div className="eyebrow">GOOD TIMES START HERE</div><h1>Make room for <em>moments</em> that matter.</h1><p className="hero-copy">From live music to unforgettable experiences, discover what’s happening around you and get your tickets in a few clicks.</p>
        <form className="searchbar" onSubmit={e=>{e.preventDefault();document.getElementById("events")?.scrollIntoView({behavior:"smooth"})}}><Search size={19} color="#999"/><input aria-label="Search events" placeholder="Search events, artists, or places..." value={query} onChange={e=>setQuery(e.target.value)}/><button type="submit">Explore</button></form>
      </div>
      <div className="hero-art"><div className="art-label">YOUR NEXT GREAT STORY</div><div className="art-ticket"><small>BOLETO / ADMIT ONE</small><strong>Make it a night to remember.</strong><div className="barcode"/><small>GOOD TIMES AWAIT</small></div><div className="art-title">Find your<br/>kind of fun.</div></div>
    </div></section>

    <section className="section" id="events"><div className="container">
      <div className="section-head"><div><div className="eyebrow">THE LINEUP</div><h2>Events worth showing up for.</h2><p className="section-sub">Handpicked experiences. Unforgettable memories.</p></div><a className="text-link" href="#events">Explore all events ↗</a></div>
      <div className="categories">{categories.map(c=><button key={c} className={`category ${active===c?"active":""}`} onClick={()=>setActive(c)}>{c}</button>)}</div>
      <div className="event-grid">{loadingEvents ? <div className="empty">Loading events…</div> : eventsError ? <div className="empty">{eventsError}</div> : filtered.length ? filtered.map(event=><article className="event-card" key={event.id}>
        <div className="event-image" style={{background:event.tone}}><div className="event-date"><b>{event.day}</b><small>{event.month}</small></div><span className="symbol">{event.symbol}</span></div>
        <div className="event-info"><div className="event-type">{event.category} · {event.tag}</div><h3>{event.title}</h3><div className="event-meta"><CalendarDays size={14}/>{event.date}</div><div className="event-meta"><MapPin size={14}/>{event.place}</div><div className="event-bottom"><div className="price">{event.price} <small>/ person</small></div><button className="card-link" onClick={()=>{setSelected(event);setQuantity(1);setError("");}}>Get tickets <ArrowRight size={13} style={{verticalAlign:"middle"}}/></button></div></div>
      </article>):<div className="empty">No published events yet. Check back soon.</div>}</div>
    </div></section>

    <section className="section" id="how" style={{paddingTop:0}}><div className="container"><div className="host-banner" id="organizers"><div><h2>Have an event worth sharing?</h2><p>Bring your people together. We’ll help you get the word out.</p></div><a className="btn" href="mailto:hello@boleto.ng?subject=I%20want%20to%20list%20an%20event">List your event <ArrowRight size={14} style={{verticalAlign:"middle"}}/></a></div></div></section>

    {selected && <div className="modal-backdrop" role="presentation" onMouseDown={e=>{if(e.target===e.currentTarget)setSelected(null);}}>
      <section className="checkout-modal" role="dialog" aria-modal="true" aria-labelledby="checkout-title">
        <button className="modal-close" aria-label="Close checkout" onClick={()=>setSelected(null)}><X size={20}/></button>
        <div className="eyebrow">SECURE CHECKOUT</div><h2 id="checkout-title">Get your tickets</h2>
        <p className="modal-event">{selected.title}</p><p className="modal-meta"><CalendarDays size={15}/>{selected.date}</p><p className="modal-meta"><MapPin size={15}/>{selected.place}</p>
        <form onSubmit={checkout}>
          <label htmlFor="buyer-email">Email address</label><input id="buyer-email" type="email" required autoComplete="email" placeholder="you@example.com" value={email} onChange={e=>setEmail(e.target.value)}/>
          <label htmlFor="ticket-quantity">Number of tickets</label><select id="ticket-quantity" value={quantity} onChange={e=>setQuantity(Number(e.target.value))}>{[1,2,3,4,5,6,7,8,9,10].map(n=><option key={n} value={n}>{n}</option>)}</select>
          <div className="checkout-total"><span>Total</span><strong>₦{(selected.amount*quantity).toLocaleString("en-NG")}</strong></div>
          {error && <p className="checkout-error" role="alert">{error}</p>}
          <button className="pay-button" type="submit" disabled={busy}>{busy?<><LoaderCircle size={17} className="spin"/> Connecting to Paystack…</>:<>Continue to Paystack <ArrowRight size={16}/></>}</button>
          <p className="secure-note"><Ticket size={14}/> Your payment is processed securely by Paystack.</p>
        </form>
      </section>
    </div>}

    <footer className="footer"><div className="container footer-inner"><a className="logo" href="#">boleto<span>.</span></a><span>Discover more. Experience more. © {new Date().getFullYear()} Boleto.</span><span>Made for moments that matter.</span></div></footer>
  </main>;
}