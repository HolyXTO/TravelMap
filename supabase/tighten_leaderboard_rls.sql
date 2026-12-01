-- =====================================================
-- 安全加固：收紧排行榜表 RLS 策略
-- 请在 Supabase 控制台 > SQL Editor 中执行此脚本
-- 作用：保留匿名游客公开读取与提交合法范围新成绩的能力，
--       禁止匿名游客任意修改 (UPDATE) 或清空 (DELETE) 他人成绩。
-- =====================================================

-- 1. travel_guess_leaderboards
drop policy if exists "public_insert_leaderboards" on public.travel_guess_leaderboards;
create policy "public_insert_leaderboards"
  on public.travel_guess_leaderboards for insert
  with check (
    score >= 0
    and score <= 50000
    and length(trim(player_name)) between 1 and 40
  );

drop policy if exists "public_update_leaderboards" on public.travel_guess_leaderboards;
create policy "editor_update_leaderboards"
  on public.travel_guess_leaderboards for update
  to authenticated
  using (public.is_travelmap_editor())
  with check (public.is_travelmap_editor());

drop policy if exists "public_delete_leaderboards" on public.travel_guess_leaderboards;
create policy "editor_delete_leaderboards"
  on public.travel_guess_leaderboards for delete
  to authenticated
  using (public.is_travelmap_editor());

-- 2. map_fill_leaderboards（若已建表则同步收紧）
do $$
begin
  if exists (
    select 1 from information_schema.tables
    where table_schema = 'public' and table_name = 'map_fill_leaderboards'
  ) then
    execute 'drop policy if exists "public_insert_map_fill" on public.map_fill_leaderboards';
    execute '
      create policy "public_insert_map_fill"
        on public.map_fill_leaderboards for insert
        with check (
          score >= 0
          and score <= 500
          and total > 0
          and total <= 500
          and score <= total
          and elapsed_seconds >= 0
          and length(trim(player_name)) between 1 and 40
        )
    ';

    execute 'drop policy if exists "public_update_map_fill" on public.map_fill_leaderboards';
    execute '
      create policy "editor_update_map_fill"
        on public.map_fill_leaderboards for update
        to authenticated
        using (public.is_travelmap_editor())
        with check (public.is_travelmap_editor())
    ';

    execute 'drop policy if exists "public_delete_map_fill" on public.map_fill_leaderboards';
    execute '
      create policy "editor_delete_map_fill"
        on public.map_fill_leaderboards for delete
        to authenticated
        using (public.is_travelmap_editor())
    ';
  end if;
end $$;
