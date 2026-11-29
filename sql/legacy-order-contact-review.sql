BEGIN;

CREATE TABLE public.order_contact_reviews (
    order_id uuid PRIMARY KEY REFERENCES public.order_contacts(order_id) ON DELETE CASCADE,
    outcome text NOT NULL CHECK (outcome = 'kept_separate'),
    reason text NOT NULL CHECK (length(btrim(reason)) BETWEEN 1 AND 300),
    reviewed_by text NOT NULL CHECK (length(btrim(reviewed_by)) BETWEEN 1 AND 320),
    reviewed_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.order_contact_reviews ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.order_contact_reviews FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON public.order_contact_reviews TO service_role;

CREATE FUNCTION public.keep_legacy_order_contact_separate(
    target_order uuid, staff_actor text, review_reason text
)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
    target public.orders;
    prior public.order_contact_reviews;
BEGIN
    IF staff_actor IS NULL OR length(btrim(staff_actor)) NOT BETWEEN 1 AND 320
        OR review_reason IS NULL OR length(btrim(review_reason)) NOT BETWEEN 1 AND 300 THEN
        RAISE EXCEPTION 'Invalid review details';
    END IF;

    SELECT * INTO target FROM public.orders WHERE id = target_order FOR UPDATE;
    IF NOT FOUND OR target.capacity_scheduler IS DISTINCT FROM 'LEGACY'
        OR target.has_order_contact IS DISTINCT FROM true
        OR target.customer_id IS NOT NULL OR target.loyalty_settled IS TRUE THEN
        RETURN 'ineligible';
    END IF;

    PERFORM 1 FROM public.order_contacts
        WHERE order_id = target_order AND contact_conflict IS TRUE FOR UPDATE;
    IF NOT FOUND THEN
        RETURN 'ineligible';
    END IF;

    SELECT * INTO prior FROM public.order_contact_reviews WHERE order_id = target_order;
    IF FOUND THEN
        IF prior.reviewed_by = staff_actor AND prior.reason = btrim(review_reason) THEN
            RETURN 'kept_separate';
        END IF;
        RETURN 'already_reviewed';
    END IF;

    INSERT INTO public.order_contact_reviews(order_id, outcome, reason, reviewed_by)
        VALUES (target_order, 'kept_separate', btrim(review_reason), staff_actor);
    RETURN 'kept_separate';
END;
$$;
REVOKE ALL ON FUNCTION public.keep_legacy_order_contact_separate(uuid, text, text)
    FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.keep_legacy_order_contact_separate(uuid, text, text)
    TO service_role;

COMMIT;
