-- Tournée Boucle — Phase 2 Migration 006
-- Remove mistakenly seeded "ici Besançon" / "Vesoul Edition" publication rows
-- and normalize the "ici Besançon" client record to L'Est Républicain (Vesoul edition).

-- 1. Remove fake "ici Besançon" / "Vesoul Edition" rows from public.publications
DELETE FROM public.publications
WHERE lower(name) IN ('ici besançon', 'ici besancon', 'ici', 'vesoul edition', 'édition vesoul', 'edition vesoul');

-- 2. Normalize the "ici Besançon" client row:
--    - Keep client name as "ici Besançon"
--    - Ensure no "ici" or "vesoul" entry exists inside magazines JSONB
--    - Store clean edition label "Vesoul" in er_edition (receives L'Est Républicain, Vesoul edition)
UPDATE public.clients
SET
  er_edition = 'Vesoul',
  magazines = COALESCE(
    (
      SELECT jsonb_agg(elem)
      FROM jsonb_array_elements(public.clients.magazines) AS elem
      WHERE lower(COALESCE(elem ->> 'name', '')) NOT LIKE '%ici%'
        AND lower(COALESCE(elem ->> 'name', '')) NOT LIKE '%vesoul%'
    ),
    '[]'::jsonb
  )
WHERE lower(name) IN ('ici besançon', 'ici besancon');
