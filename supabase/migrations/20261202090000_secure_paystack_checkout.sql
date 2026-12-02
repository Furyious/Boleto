-- Secure Paystack checkout foundation for Boleto.
-- Apply only after review; this migration is intentionally not run by this commit.

alter table public.ticket_types
  add column if not exists quantity_reserved integer not null default 0
  check (quantity_reserved >= 0);

alter table public.orders
  add column if not exists expires_at timestamptz;

create or replace function public.create_ticket_order(
  p_ticket_type_id uuid,
  p_quantity integer,
  p_email text
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ticket public.ticket_types%rowtype;
  v_event public.events%rowtype;
  v_expired integer := 0;
  v_order_id uuid;
  v_reference text;
  v_total bigint;
begin
  if p_quantity is null or p_quantity < 1 or p_quantity > 10 then
    raise exception 'Quantity must be between 1 and 10' using errcode = '22023';
  end if;
  if p_email is null or length(trim(p_email)) > 254
     or trim(p_email) !~* '^[A-Z0-9._%+-]+@[A-Z0-9.-]+[.][A-Z]{2,}$' then
    raise exception 'A valid email address is required' using errcode = '22023';
  end if;

  select * into v_ticket
  from public.ticket_types
  where id = p_ticket_type_id
  for update;

  if not found or not v_ticket.is_active then
    raise exception 'This ticket type is unavailable' using errcode = 'P0001';
  end if;

  select * into v_event
  from public.events
  where id = v_ticket.event_id;

  if not found or v_event.status <> 'published' then
    raise exception 'This event is not available for sale' using errcode = 'P0001';
  end if;
  if v_ticket.sales_start is not null and now() < v_ticket.sales_start then
    raise exception 'Ticket sales have not started' using errcode = 'P0001';
  end if;
  if v_ticket.sales_end is not null and now() > v_ticket.sales_end then
    raise exception 'Ticket sales have ended' using errcode = 'P0001';
  end if;

  -- Release stale pending reservations for this ticket type while holding its row lock.
  select coalesce(sum(oi.quantity), 0)::integer into v_expired
  from public.order_items oi
  join public.orders o on o.id = oi.order_id
  where oi.ticket_type_id = p_ticket_type_id
    and o.status = 'pending'
    and o.expires_at <= now();

  if v_expired > 0 then
    update public.orders o
    set status = 'cancelled', updated_at = now()
    where o.status = 'pending'
      and o.expires_at <= now()
      and exists (
        select 1 from public.order_items oi
        where oi.order_id = o.id and oi.ticket_type_id = p_ticket_type_id
      );

    update public.ticket_types
    set quantity_reserved = greatest(0, quantity_reserved - v_expired),
        updated_at = now()
    where id = p_ticket_type_id;
  end if;

  if (select count(*) from public.orders
      where lower(buyer_email) = lower(trim(p_email))
        and status = 'pending' and expires_at > now()) >= 3 then
    raise exception 'Too many active checkout attempts. Please try again shortly' using errcode = 'P0001';
  end if;

  select * into v_ticket
  from public.ticket_types
  where id = p_ticket_type_id;

  if v_ticket.quantity_total - v_ticket.quantity_sold - v_ticket.quantity_reserved < p_quantity then
    raise exception 'Not enough tickets are available' using errcode = 'P0001';
  end if;

  v_total := v_ticket.price_kobo * p_quantity;
  v_reference := 'BOL-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 24));

  insert into public.orders (
    reference, buyer_email, status, currency, subtotal_kobo, fees_kobo,
    total_kobo, expires_at
  ) values (
    v_reference, lower(trim(p_email)), 'pending', 'NGN', v_total, 0,
    v_total, now() + interval '20 minutes'
  ) returning id into v_order_id;

  insert into public.order_items (
    order_id, ticket_type_id, event_title_snapshot, ticket_name_snapshot,
    unit_price_kobo, quantity, line_total_kobo
  ) values (
    v_order_id, p_ticket_type_id, v_event.title, v_ticket.name,
    v_ticket.price_kobo, p_quantity, v_total
  );

  update public.ticket_types
  set quantity_reserved = quantity_reserved + p_quantity,
      updated_at = now()
  where id = p_ticket_type_id;

  return jsonb_build_object(
    'order_id', v_order_id,
    'reference', v_reference,
    'amount_kobo', v_total,
    'email', lower(trim(p_email)),
    'event_title', v_event.title,
    'quantity', p_quantity
  );
end;
$$;

create or replace function public.cancel_ticket_order(p_reference text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order public.orders%rowtype;
  v_item public.order_items%rowtype;
begin
  select * into v_order from public.orders where reference = p_reference;
  if not found then return false; end if;

  select * into v_item from public.order_items where order_id = v_order.id limit 1;
  if not found then return false; end if;

  perform 1 from public.ticket_types
  where id = v_item.ticket_type_id
  for update;

  select * into v_order from public.orders where id = v_order.id for update;
  if v_order.status <> 'pending' then return false; end if;

  update public.ticket_types
  set quantity_reserved = greatest(0, quantity_reserved - v_item.quantity),
      updated_at = now()
  where id = v_item.ticket_type_id;

  update public.orders
  set status = 'cancelled', updated_at = now()
  where id = v_order.id;

  return true;
end;
$$;

create or replace function public.fulfill_paystack_order(
  p_reference text,
  p_transaction_id text,
  p_payload jsonb
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order public.orders%rowtype;
  v_item public.order_items%rowtype;
  v_ticket public.ticket_types%rowtype;
  v_event_id uuid;
begin
  select * into v_order from public.orders where reference = p_reference;
  if not found then
    raise exception 'Order not found' using errcode = 'P0002';
  end if;

  select * into v_item from public.order_items where order_id = v_order.id limit 1;
  if not found then raise exception 'Order has no ticket item' using errcode = 'P0001'; end if;

  select * into v_ticket from public.ticket_types where id = v_item.ticket_type_id for update;
  if not found then raise exception 'Ticket type not found' using errcode = 'P0002'; end if;

  select * into v_order from public.orders where id = v_order.id for update;
  if v_order.status = 'paid' then
    return jsonb_build_object('status', 'paid', 'reference', v_order.reference);
  end if;

  if v_order.status <> 'pending' then
    return jsonb_build_object(
      'status', 'paid_unfulfilled',
      'reference', p_reference,
      'message', 'Payment succeeded after the order was cancelled; manual reconciliation is required.'
    );
  end if;

  -- Record the transaction only after the order is eligible for fulfillment.
  -- This avoids permanently marking a paid-but-unfulfilled order as a duplicate.
  if v_ticket.quantity_sold + v_item.quantity > v_ticket.quantity_total then
    return jsonb_build_object(
      'status', 'paid_unfulfilled',
      'reference', p_reference,
      'message', 'Payment succeeded but inventory could not be confirmed; manual reconciliation is required.'
    );
  end if;

  insert into public.payment_events (
    provider, provider_event_id, event_type, order_reference, payload, processed_at
  ) values (
    'paystack', 'transaction:' || p_transaction_id, 'charge.success',
    p_reference, coalesce(p_payload, '{}'::jsonb), now()
  ) on conflict (provider_event_id) do nothing
  returning id into v_event_id;

  if v_event_id is null then
    return jsonb_build_object('status', 'duplicate', 'reference', p_reference);
  end if;

  update public.ticket_types
  set quantity_reserved = greatest(0, quantity_reserved - v_item.quantity),
      quantity_sold = quantity_sold + v_item.quantity,
      updated_at = now()
  where id = v_item.ticket_type_id
    and quantity_sold + v_item.quantity <= quantity_total;

  if not found then
    raise exception 'Payment succeeded but inventory could not be confirmed; manual reconciliation is required.'
      using errcode = 'P0001';
  end if;

  update public.orders
  set status = 'paid', paystack_reference = p_reference,
      paid_at = now(), updated_at = now()
  where id = v_order.id;

  insert into public.tickets (
    order_item_id, ticket_type_id, event_id, owner_email, status
  )
  select v_item.id, v_item.ticket_type_id, tt.event_id,
         v_order.buyer_email, 'valid'
  from public.ticket_types tt
  cross join generate_series(1, v_item.quantity)
  where tt.id = v_item.ticket_type_id;

  return jsonb_build_object(
    'status', 'paid',
    'reference', p_reference,
    'event_title', v_item.event_title_snapshot,
    'quantity', v_item.quantity,
    'amount_kobo', v_order.total_kobo
  );
end;
$$;

revoke all on function public.create_ticket_order(uuid, integer, text) from public, anon, authenticated;
revoke all on function public.cancel_ticket_order(text) from public, anon, authenticated;
revoke all on function public.fulfill_paystack_order(text, text, jsonb) from public, anon, authenticated;
grant execute on function public.create_ticket_order(uuid, integer, text) to service_role;
grant execute on function public.cancel_ticket_order(text) to service_role;
grant execute on function public.fulfill_paystack_order(text, text, jsonb) to service_role;
