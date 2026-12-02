# Boleto Paystack Edge Functions

These functions are the server-side payment boundary. They use Supabase's built-in server credentials and the custom `PAYSTACK_SECRET_KEY`; no Paystack secret is sent to the browser or stored in Vercel.

## Functions

- `paystack-initialize`: atomically reserves inventory and initializes a Paystack transaction.
- `paystack-verify`: verifies a transaction directly with Paystack, checks the stored order amount/currency/email, fulfills the order idempotently, then returns the issued ticket codes to the buyer's verified return session.
- `paystack-webhook`: authenticates the raw webhook body using Paystack's signature, checks the signed transaction fields against the stored order, then invokes the same idempotent fulfillment routine. It does not make a second Paystack API verification request.

## Required Supabase function secrets

Configure this as a Supabase Edge Function secret named `PAYSTACK_SECRET_KEY`:

- If the key is currently stored in Supabase Vault or another database record, it is **not** automatically exposed as a Deno environment variable. Do not retrieve it into chat or commit it. Add it to the Edge Function secrets configuration through the Supabase Dashboard instead.

Recommended before configuring the Paystack webhook:

- `PAYSTACK_WEBHOOK_SECRET`: the Paystack webhook signing secret beginning with `whsec_`. When configured, the function validates the modern timestamped `Paystack-Signature` header (including its 5-minute replay window). Otherwise it falls back to the legacy `x-paystack-signature` HMAC using `PAYSTACK_SECRET_KEY`.
- `BOLETO_SITE_URL`: the public Boleto origin, used for Paystack's callback URL.
- `PAYSTACK_LIVE_ENABLED=false`: keep this false until launch checks and end-to-end tests are approved. The Edge Functions reject live-key transactions unless this is exactly `true`.

Supabase supplies `SUPABASE_URL` and `SUPABASE_SECRET_KEYS` to Edge Functions. The functions send the Supabase secret key only in the `apikey` header, never as a browser variable or a Bearer token.

## Ticket access

After Paystack's server-side transaction verification succeeds and the order is fulfilled, the return page displays each issued ticket's `qr_token` as its ticket code. The code is not exposed by the public events endpoint. This is a basic code-based admission flow; a scannable QR presentation and organizer check-in validation still need to be implemented and tested before live launch.

## Deployment order (not run by this commit)

1. Review and apply `migrations/20261202090000_secure_paystack_checkout.sql`.
2. Set the required function secrets in Supabase Dashboard > Edge Functions > Secrets.
3. Deploy the three functions in `functions/` using this directory's `config.toml`.
4. Configure the Paystack webhook URL as `https://<project-ref>.supabase.co/functions/v1/paystack-webhook`.
5. Test with Paystack test credentials and verify reservation expiry, duplicate webhook delivery, amount mismatch, failed payments, ticket access, and check-in validation.
6. Only after approval and end-to-end verification should live payments be enabled.

Do not deploy the functions or apply the migration to production until the Boleto owner explicitly approves that step.
