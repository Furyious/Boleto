# Boleto

Event discovery and ticketing platform built with Next.js, TypeScript and Tailwind CSS.

## Getting started

```bash
npm install
npm run dev
```

Open http://localhost:3000.

## Current status

The initial responsive event-discovery experience is in place. Event listings are sample content. Ticket checkout, authentication, organizer management, QR ticket issuance and payment processing are not connected yet and must be implemented before accepting real orders.

## Next milestones

- Persistent event, organizer, customer and order data
- Buyer authentication and organizer dashboard
- Ticket inventory, reservations and order management
- Payment gateway integration and verified payment webhooks
- Unique QR ticket generation and check-in scanning


## Paystack configuration

Add `PAYSTACK_SECRET_KEY` to your local `.env.local` or your deployment provider's server-side environment variables. Never commit the real key or paste it into source code. The current hosted-checkout flow initializes transactions on the server and verifies the Paystack reference on return; it does not expose the secret key to the browser.

The public key is not required for this hosted-redirect flow. It will only be needed if Boleto later switches to Paystack Inline.

**Live-charge safety:** requests using an `sk_live_` key are blocked unless `PAYSTACK_LIVE_ENABLED=true`. Keep this unset for now. Real payments should only be enabled after persistent order storage, verified webhooks, inventory reservation, and ticket delivery/check-in are implemented and tested. Sample event prices are currently hard-coded and must be replaced with real event records before launch.
