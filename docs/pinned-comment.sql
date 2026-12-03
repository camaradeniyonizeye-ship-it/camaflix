-- ============================================================--
-- Camaflix — Global Pinned Admin Comment cleanup & setup
-- Run ONCE in Supabase SQL Editor BEFORE saving a pinned comment
-- from the Owner Portal (Comments tab).
-- ============================================================--

-- 1. Add the global-pinned flag (safe to re-run)
ALTER TABLE public.comments
  ADD COLUMN IF NOT EXISTS is_global_pinned boolean NOT NULL DEFAULT false;

-- 2. Delete ALL old pinned comments (per-movie pins + legacy pins)
DELETE FROM public.comments WHERE is_pinned = true;
DELETE FROM public.comments WHERE is_global_pinned = true;

-- 3. Delete ALL old auto-generated admin / movie-details comments
--    (the old "pinned to ALL movies" feature posted one per movie)
DELETE FROM public.comments
WHERE lower(trim(name)) IN ('camaflix admin', 'camarade', 'admin');

-- 4. Delete leftover template comments that still contain the old
--    {title}/{dubber} placeholders or the old promo template text
DELETE FROM public.comments
WHERE text LIKE '%{title}%' OR text LIKE '%{dubber}%'
   OR text LIKE '%yasobanuwe na%';

-- 5. Insert the single clean global pinned comment.
--    It renders at the top of EVERY /watch/<slug> page (movies AND
--    series), including brand-new titles uploaded later.
--    The renderer turns the phone number into a clickable red link.
INSERT INTO public.comments (movie, name, text, parent, is_global_pinned)
VALUES (
  '*global*',
  'CamaFlix Admin',
  'Abantu bashaka kudushyigikira (Agafanta) MoMo yacu ni 0798373539 (Camarade)',
  NULL,
  true
);

-- 6. Verify: exactly ONE global pinned comment should exist
SELECT id, movie, name, text, is_global_pinned, created_at
FROM public.comments
WHERE is_global_pinned = true;
