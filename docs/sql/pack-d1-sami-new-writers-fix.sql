-- GolpoNeer Pack D1 — Sami Chisti New Writers Shelf Data Fix (MANUAL ONLY)
--
-- DO NOT run automatically and DO NOT place inside supabase/migrations/.
-- Review the preview SELECT output first, then run the guarded UPDATE manually
-- in the Supabase SQL editor.
--
-- Root-cause diagnosis (live public metadata check, 2026-12-25):
--   1. The RPC filter public.get_new_writer_story_ids(10) is working as designed:
--        lower(p.username) <> 'golponeer'
--        and coalesce(s.origin_type, 'original') <> 'classic'
--        and not coalesce(s.pd_verified, false)
--   2. Story row 7839bb43-270c-4a66-b54e-d1cf0e763a5b
--        title:             প্রফেসর ঈশান
--        slug:              প্রফেসর-ঈশান
--        author:            @sami_chisti (Sami Chisti)
--        status:            ongoing
--        featured_position: 6
--        published_at:      2026-12-22T08:41:55.625875+00:00
--        origin_type:       'classic'      <-- causes exclusion
--        original_author:   'Sami Chisti'
--        pd_verified:       false
--   3. Clearing origin_type back to 'original' and clearing classic attribution
--      columns matches src/pages/write.tsx when saving an original story.
--      The WHERE clause guards against touching any non-classic or pd_verified row.

-- 1. Preview current row before changing anything:
select id, title, slug, origin_type, original_author, original_title,
       edition_source, publication_details, pd_verified, status,
       featured_position, published_at
from public.stories
where id = '7839bb43-270c-4a66-b54e-d1cf0e763a5b';

-- 2. Apply guarded transactional data fix (expects 1 row updated):
begin;
update public.stories
set origin_type = 'original',
    original_author = null,
    original_title = null,
    edition_source = null,
    publication_details = null
where id = '7839bb43-270c-4a66-b54e-d1cf0e763a5b'
  and origin_type = 'classic'
  and coalesce(pd_verified, false) = false;
commit;

-- 3. Verify updated row:
select id, title, slug, origin_type, original_author, original_title,
       edition_source, publication_details, pd_verified, status,
       featured_position, published_at
from public.stories
where id = '7839bb43-270c-4a66-b54e-d1cf0e763a5b';

-- 4. Verify New Writers RPC now includes Sami Chisti in debut order
--    (MR TUFAJJOL -> Sami Chisti -> Risad):
select * from public.get_new_writer_story_ids(10);
