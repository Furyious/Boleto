"use client";

import { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import { CheckCircle2, CircleAlert, LoaderCircle, Ticket } from "lucide-react";

type TicketAccess = { code: string; status: string };
type Result = { status: "success" | "failed"; reference?: string; amount?: number; currency?: string; eventTitle?: string; quantity?: number; tickets?: TicketAccess[]; message?: string };

function VerifyPaymentContent() {
  const params = useSearchParams();
  const reference = params.get("reference");
  const [result,setResult] = useState<Result | null>(null);
  const [loading,setLoading] = useState(true);

  useEffect(() => {
    if (!reference) { setResult({status:"failed",message:"No payment reference was provided."}); setLoading(false); return; }
    fetch(`/api/paystack/verify?reference=${encodeURIComponent(reference)}`, {cache:"no-store"})
      .then(async response => {
        const data = await response.json();
        setResult(response.ok ? data : {status:"failed",message:data.message || data.error || "Payment verification failed."});
      })
      .catch(() => setResult({status:"failed",message:"We could not verify this payment. Please contact support before trying again."}))
      .finally(() => setLoading(false));
  },[reference]);

  return <main className="verify-page"><section className="verify-card">
    <a className="logo" href="/">boleto<span>.</span></a>
    {loading ? <><LoaderCircle className="verify-icon spin" size={48}/><h1>Verifying your payment</h1><p>Please wait while Paystack confirms your transaction. Do not close this page.</p></> :
      result?.status === "success" ? <><CheckCircle2 className="verify-icon success" size={54}/><h1>Payment confirmed!</h1><p>Your payment for <strong>{result.eventTitle}</strong> has been verified.</p><div className="verify-details"><span>Tickets</span><strong>{result.quantity}</strong><span>Amount paid</span><strong>₦{((result.amount || 0)/100).toLocaleString("en-NG")}</strong><span>Reference</span><strong className="reference">{result.reference}</strong></div>
        <div className="issued-tickets"><h2><Ticket size={18}/> Your ticket codes</h2>{result.tickets?.map((ticket,index)=><div className="issued-ticket" key={ticket.code}><span>Ticket {index+1}</span><strong>{ticket.code}</strong><small>{ticket.status}</small></div>)}</div>
        <p className="verify-footnote">Save these ticket codes. Present the code at the event for validation. Keep your payment reference for support.</p></> :
      <><CircleAlert className="verify-icon failed" size={54}/><h1>Payment not confirmed</h1><p>{result?.message || "We couldn't confirm this transaction."}</p><p className="verify-footnote">If your account was debited, please contact Boleto support with your payment reference before attempting another payment.</p></>}
    <Link className="btn btn-dark verify-home" href="/">Back to Boleto</Link>
  </section></main>;
}

export default function VerifyPayment() {
  return <Suspense fallback={<main className="verify-page"><section className="verify-card"><a className="logo" href="/">boleto<span>.</span></a><p>Loading payment details…</p></section></main>}><VerifyPaymentContent /></Suspense>;
}
