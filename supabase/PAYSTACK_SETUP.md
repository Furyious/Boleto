# Boleto Paystack Edge Functions

These functions are the server-side payment boundary. They use the Supabase project's built-in server credentials and the custom `PAYSTACK_SECRET_KEY`; no Paystack secret is sent to the browser or stored in Vercel.

## Functions

- `paystack-initialize`: atomically reserves inventory and initializes a Paystack transaction.
- `paystack-verify`: verifies a transaction directly with Paystack, checks the stored order amount/currency/email, then fulfills the order once.
- `paystack-webhook`: validates Paystack's webhook signature on the raw body, independently verifies the transaction, and invokes the same idempotent fulfillment routine.

## Required Supabase function secrets

Configure this as a Supabase Edge Function secret named `PAYSTACK_SECRET_KEY`:

- If the key is currently stored in Supabase Vault or another database record, it is **not** automatically exposed as a Deno environment variable. Do not retrieve it into chat or commit it. Add it to the Edge Function secrets configuration through the Supabase Dashboard instead.

Recommended before configuring the Paystack webhook:

- `PAYSTACK_WEBHOOK_SECRET`: the Paystack webhook signing secret beginning with `whsec_`. Until configured, the webhook validates the legacy `x-paystack-signature` using `PAYSTACK_SECRET_KEY`.
- `BOLETO_SITE_URL`: the public Boleto origin, used for Paystack's callback URL, e.g. `https://boleto-furymask05-2213.vercel.app`.
- `PAYSTACK_LIVE_ENABLED=false`: keep this false until launch checks and end-to-end tests are approved. The Edge Functions reject live-key transactions unless this is exactly `true`.

Supabase supplies `SUPABASE_URL` and `SUPABASE_SECRET_KEYS` to Edge Functions. The functions send the Supabase secret key only in the `apikey` header, never as a browser variable or a Bearer token.

## Deployment order (not run by this commit)

1. Review and apply `migrations/20261202090000_secure_paystack_checkout.sql`.
2. Set the required function secrets in Supabase Dashboard > Edge Functions > Secrets.
3. Deploy the three functions in `functions/` using this directory's `config.toml`.
4. Configure the Paystack webhook URL as `https://<project-ref>.supabase.co/functions/v1/paystack-webhook`.
5. Test with Paystack test credentials and verify reservation expiry, duplicate webhook delivery, amount mismatch, failed payments, and successful ticket issuance.
6. Only after approval and end-to-end verification should live payments be enabled.

Do not deploy the functions or apply the migration to production until the Boleto owner explicitly approves that step.
