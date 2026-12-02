"use client";

import { useEffect, useMemo, useState } from "react";
import { ArrowRight, CalendarDays, MapPin, Search, X, LoaderCircle, Ticket, UserRoundPlus } from "lucide-react";

type EventCard = {
  id: string; ticketTypeId: string | null; title: string; category: string;
  day: string; month: string; date: string; place: string; price: string;
  amount: number; symbol: string; tone: string; tag: string;
};

type SignupStage = "signup" | "payment";

export default function Home() {
  const [events,setEvents] = useState<EventCard[]>([]);
  const [loadingEvents,setLoadingEvents] = useState(true);
  const [eventsError,setEventsError] = useState("");
  const [active,setActive] = useState("All parties");
  const [query,setQuery] = useState("");
  const [selected,setSelected] = useState<EventCard | null>(null);
  const [stage,setStage] = useState<SignupStage>("signup");
  const [name,setName] = useState("");
  const [email,setEmail] = useState("");
  const [phone,setPhone] = useState("");
  const [password,setPassword] = useState("");
  const [quantity,setQuantity] = useState(1);
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState("");
  const [signupNotice,setSignupNotice] = useState("");

  useEffect(() => {
    let cancelled = false;
    fetch("/api/events", { cache: "no-store" })
      .then(async response => {
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || "Could not load parties.");
        return data.events as EventCard[];
      })
      .then(data => { if (!cancelled) setEvents(data); })
      .catch(err => { if (!cancelled) setEventsError(err instanceof Error ? err.message : "Could not load parties."); })
      .finally(() => { if (!cancelled) setLoadingEvents(false); });
    return () => { cancelled = true; };
  }, []);

  const categories = useMemo(() => ["All parties", ...Array.from(new Set(events.map(event => event.category)))], [events]);
  const filtered = useMemo(() => events.filter(event =>
    (active === "All parties" || event.category === active) &&
    (event.title+" "+event.place+" "+event.category).toLowerCase().includes(query.toLowerCase())
  ),[events,active,query]);

  function openSignup(event: EventCard) {
    setSelected(event); setStage("signup"); setQuantity(1); setError(""); setSignupNotice("");
  }

  async function createAccount(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const supabaseKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
    if (!selected?.ticketTypeId || !supabaseUrl || !supabaseKey) {
      setError("Sign-up is temporarily unavailable. Please try again later."); return;
    }
    setBusy(true); setError("");
    try {
      const response = await fetch(`${supabaseUrl}/auth/v1/signup`, {
        method:"POST",
        headers:{apikey:supabaseKey,"Content-Type":"application/json"},
        body:JSON.stringify({email:email.trim(),password,data:{full_name:name.trim(),phone:phone.trim()}}),
      });
      const data = await response.json();
      if (!response.ok) {
        const message = String(data.msg || data.message || data.error_description || data.error || "");
        if (/already registered|already exists/i.test(message)) {
          throw new Error("An account already exists with this email. Use another email address or sign in first.");
        }
        throw new Error(message || "We couldn't create your account. Please check your details and try again.");
      }
      setSignupNotice(data.session ? "Your account is ready. Continue to secure payment." : "Your account has been created. If email confirmation is enabled, check your inbox after checkout.");
      setStage("payment");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Sign-up failed. Please try again.");
    } finally { setBusy(false); }
  }

  async function checkout(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!selected?.ticketTypeId) return;
    setBusy(true); setError("");
    try {
      const response = await fetch("/api/paystack/initialize", {
        method:"POST", headers:{"Content-Type":"application/json"},
        body:JSON.stringify({ticketTypeId:selected.ticketTypeId,email:email.trim(),quantity,buyerName:name.trim(),buyerPhone:phone.trim()})
      });
      const data = await response.json();
      if (!response.ok || !data.authorization_url) throw new Error(data.error || "Unable to start payment. Please try again.");
      window.location.assign(data.authorization_url);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong.");
      setBusy(false);
    }
  }

  return <main className="parties-page">
    <header className="topbar"><div className="container topbar-inner">
      <a className="logo" href="/">boleto<span>.</span></a>
      <div className="topbar-note">PARTY TICKETS · NIGERIA</div>
      <a className="organizer-link" href="mailto:hello@boleto.ng?subject=List%20my%20party">List your party <ArrowRight size={14}/></a>
    </div></header>

    <section className="party-intro"><div className="container">
      <div className="eyebrow">FIND YOUR NEXT NIGHT OUT</div>
      <div className="party-intro-row"><div><h1>Parties happening <em>soon.</em></h1><p>Pick a party. Get your pass. Meet us there.</p></div>
        <form className="party-search" onSubmit={e=>e.preventDefault()}><Search size={18}/><input aria-label="Search parties" placeholder="Search parties, DJs or venues" value={query} onChange={e=>setQuery(e.target.value)}/>{query && <button type="button" onClick={()=>setQuery("")} aria-label="Clear search"><X size={16}/></button>}</form>
      </div>
      <div className="categories">{categories.map(category=><button key={category} className={`category ${active===category?"active":""}`} onClick={()=>setActive(category)}>{category}</button>)}</div>
    </div></section>

    <section className="section party-list" id="parties"><div className="container">
      <div className="section-head"><div><div className="eyebrow">THE LINEUP</div><h2>Choose your party</h2><p className="section-sub">{loadingEvents ? "Finding live events…" : `${filtered.length} ${filtered.length===1?"party":"parties"} to explore`}</p></div></div>
      <div className="event-grid">{loadingEvents ? <div className="empty">Loading parties…</div> : eventsError ? <div className="empty">{eventsError}</div> : filtered.length ? filtered.map(event=><article className="event-card" key={event.id}>
        <div className="event-image" style={{background:event.tone}}><div className="event-date"><b>{event.day}</b><small>{event.month}</small></div><span className="symbol">{event.symbol}</span><span className="event-tag">{event.tag}</span></div>
        <div className="event-info"><div className="event-type">{event.category}</div><h3>{event.title}</h3><div className="event-meta"><CalendarDays size={14}/>{event.date}</div><div className="event-meta"><MapPin size={14}/>{event.place}</div><div className="event-bottom"><div className="price">{event.price} <small>/ ticket</small></div><button className="card-link" disabled={!event.ticketTypeId} onClick={()=>openSignup(event)}>Get tickets <ArrowRight size={14}/></button></div></div>
      </article>) : <div className="empty">No parties match that search. Try another category or search term.</div>}</div>
    </div></section>

    <footer className="footer"><div className="container footer-inner"><a className="logo" href="/">boleto<span>.</span></a><span>Good nights start here. © {new Date().getFullYear()} Boleto.</span><span>For the love of going out.</span></div></footer>

    {selected && <div className="modal-backdrop" role="presentation" onMouseDown={e=>{if(e.target===e.currentTarget)setSelected(null);}}>
      <section className="checkout-modal signup-modal" role="dialog" aria-modal="true" aria-labelledby="checkout-title">
        <button className="modal-close" aria-label="Close" onClick={()=>setSelected(null)}><X size={20}/></button>
        <div className="eyebrow">{stage==="signup"?"FIRST, CREATE YOUR ACCOUNT":"ALMOST THERE"}</div>
        <h2 id="checkout-title">{stage==="signup"?"Join Boleto":"Your party pass"}</h2>
        <p className="modal-event">{selected.title}</p><p className="modal-meta"><CalendarDays size={15}/>{selected.date}</p><p className="modal-meta"><MapPin size={15}/>{selected.place}</p>
        {stage==="signup" ? <form onSubmit={createAccount}>
          <p className="signup-explainer"><UserRoundPlus size={16}/> Create your Boleto account before paying. Your tickets and updates will be linked to your email.</p>
          <label htmlFor="buyer-name">Full name</label><input id="buyer-name" required autoComplete="name" placeholder="Your full name" value={name} onChange={e=>setName(e.target.value)}/>
          <label htmlFor="buyer-email">Email address</label><input id="buyer-email" type="email" required autoComplete="email" placeholder="you@example.com" value={email} onChange={e=>setEmail(e.target.value)}/>
          <label htmlFor="buyer-phone">Phone number</label><input id="buyer-phone" type="tel" required autoComplete="tel" placeholder="080…" value={phone} onChange={e=>setPhone(e.target.value)}/>
          <label htmlFor="buyer-password">Create password</label><input id="buyer-password" type="password" required minLength={8} autoComplete="new-password" placeholder="At least 8 characters" value={password} onChange={e=>setPassword(e.target.value)}/>
          {error && <p className="checkout-error" role="alert">{error}</p>}
          <button className="pay-button" type="submit" disabled={busy}>{busy?<><LoaderCircle size={17} className="spin"/> Creating account…</>:<>Create account & continue <ArrowRight size={16}/></>}</button>
          <p className="secure-note">Your account is created securely with Supabase Auth.</p>
        </form> : <form onSubmit={checkout}>
          {signupNotice && <p className="signup-success">{signupNotice}</p>}
          <div className="account-summary"><span>Signed up as</span><strong>{name}</strong><small>{email}</small></div>
          <label htmlFor="ticket-quantity">Number of tickets</label><select id="ticket-quantity" value={quantity} onChange={e=>setQuantity(Number(e.target.value))}>{[1,2,3,4,5,6,7,8,9,10].map(n=><option key={n} value={n}>{n}</option>)}</select>
          <div className="checkout-total"><span>Estimated total</span><strong>₦{(selected.amount*quantity).toLocaleString("en-NG")}</strong></div>
          {error && <p className="checkout-error" role="alert">{error}</p>}
          <button className="pay-button" type="submit" disabled={busy}>{busy?<><LoaderCircle size={17} className="spin"/> Connecting to Paystack…</>:<>Continue to secure payment <ArrowRight size={16}/></>}</button>
          <button className="back-signup" type="button" onClick={()=>{setStage("signup");setError("");}}>Back to account details</button>
          <p className="secure-note"><Ticket size={14}/> Payment is verified by Paystack before tickets are issued.</p>
        </form>}
      </section>
    </div>}
  </main>;
}
