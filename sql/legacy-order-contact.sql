BEGIN;

CREATE TABLE public.order_contacts (
    order_id uuid PRIMARY KEY REFERENCES public.orders(id) ON DELETE CASCADE,
    checkout_id uuid NOT NULL,
    full_name text NOT NULL CHECK (length(full_name) BETWEEN 1 AND 300),
    phone text CHECK (length(phone) <= 80),
    email text CHECK (length(email) <= 320),
    address text CHECK (length(address) <= 2000),
    match_method text CHECK (match_method IN ('email', 'phone', 'new', 'email_retry', 'phone_retry')),
    contact_conflict boolean,
    captured_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.order_contacts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.order_contacts FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.order_contacts TO authenticated;
CREATE POLICY admin_select_order_contacts ON public.order_contacts
    FOR SELECT TO authenticated USING (true);

-- Store the contact in the same transaction as the existing LEGACY order insert.
-- The public checkout function remains invoker-rights, so orders' RLS and
-- existing insert triggers still apply. The helper cannot be called as an RPC.
CREATE FUNCTION public.capture_legacy_order_contact()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE contact jsonb := nullif(current_setting('rtk.legacy_order_contact', true), '')::jsonb;
BEGIN
    IF contact IS NOT NULL AND contact->>'key' = NEW.idempotency_key::text THEN
        INSERT INTO public.order_contacts (order_id, checkout_id, full_name, phone, email, address, match_method, contact_conflict)
        VALUES (NEW.id, (contact->>'checkoutId')::uuid, contact->>'fullName',
            contact->>'phone', contact->>'email', contact->>'address',
            contact->>'matchMethod', (contact->>'contactConflict')::boolean);
        PERFORM set_config('rtk.legacy_order_contact', '', true);
    END IF;
    RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.capture_legacy_order_contact() FROM PUBLIC, anon, authenticated, service_role;
CREATE TRIGGER capture_legacy_order_contact
    AFTER INSERT ON public.orders FOR EACH ROW EXECUTE FUNCTION public.capture_legacy_order_contact();

CREATE FUNCTION public.submit_legacy_order_with_contact(order_data jsonb, contact_data jsonb, checkout_id uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY INVOKER SET search_path = ''
AS $$
DECLARE input public.orders;
        inserted_id uuid;
BEGIN
    input := jsonb_populate_record(NULL::public.orders, order_data);
    IF checkout_id IS NULL OR input.idempotency_key IS NULL
        OR jsonb_typeof(contact_data) IS DISTINCT FROM 'object' THEN
        RAISE EXCEPTION 'Incomplete checkout contact';
    END IF;
    PERFORM set_config('rtk.legacy_order_contact', jsonb_build_object(
        'key', input.idempotency_key, 'checkoutId', checkout_id,
        'fullName', nullif(btrim(contact_data->>'fullName'), ''),
        'matchMethod', contact_data->>'matchMethod',
        'contactConflict', contact_data->'contactConflict',
        'phone', nullif(btrim(contact_data->>'phone'), ''),
        'email', nullif(btrim(contact_data->>'email'), ''),
        'address', CASE WHEN input.order_type = 'delivery'
            THEN nullif(btrim(contact_data->>'address'), '') ELSE NULL END
    )::text, true);
    INSERT INTO public.orders (
        customer_id, subtotal, discount, discount_code,
        discount_amount, discount_label, delivery_fee, delivery_straight_line_miles,
        delivery_route_miles, delivery_distance_source, total, loyalty_discount,
        loyalty_points_redeem_pending, loyalty_points_earned_pending, loyalty_reward_applied, loyalty_expected_balance,
        loyalty_settled, order_type, notes, order_ref,
        payment_preference, preferred_time, asap_requested, communication_preference,
        idempotency_key
    ) VALUES (
        input.customer_id, input.subtotal, input.discount,
        input.discount_code, input.discount_amount, input.discount_label,
        input.delivery_fee, input.delivery_straight_line_miles, input.delivery_route_miles,
        input.delivery_distance_source, input.total, input.loyalty_discount,
        input.loyalty_points_redeem_pending, input.loyalty_points_earned_pending, input.loyalty_reward_applied,
        input.loyalty_expected_balance, input.loyalty_settled, input.order_type,
        input.notes, input.order_ref, input.payment_preference,
        input.preferred_time, input.asap_requested, input.communication_preference,
        input.idempotency_key
    ) RETURNING id INTO inserted_id;
    RETURN inserted_id;
END;
$$;
REVOKE ALL ON FUNCTION public.submit_legacy_order_with_contact(jsonb, jsonb, uuid) FROM PUBLIC, service_role;
GRANT EXECUTE ON FUNCTION public.submit_legacy_order_with_contact(jsonb, jsonb, uuid) TO anon, authenticated;

COMMIT;
