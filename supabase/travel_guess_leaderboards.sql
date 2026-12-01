-- =====================================================
-- Travel Guess Game Leaderboard Cloud Table
-- 请在 Supabase 控制台 > SQL Editor 中执行此脚本以支持跨设备云端实时同步
-- =====================================================

create table if not exists public.travel_guess_leaderboards (
  id text primary key,
  category text not null check (category in ('global', 'domestic', 'foreign')),
  player_name text not null,
  score integer not null,
  date timestamptz not null default now(),
  best_dist double precision not null,
  avg_dist double precision not null,
  history jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now()
);

-- 创建索引以加速排行榜按分类及得分快速检索
create index if not exists idx_leaderboard_cat_score
  on public.travel_guess_leaderboards (category, score desc, avg_dist asc, date desc);

-- 启用 Row Level Security (RLS)
alter table public.travel_guess_leaderboards enable row level security;

-- 策略 1：允许所有人公开读取排行榜（全球/国内/国外 Top 10）
drop policy if exists "public_read_leaderboards" on public.travel_guess_leaderboards;
create policy "public_read_leaderboards"
  on public.travel_guess_leaderboards for select
  using (true);

-- 策略 2：允许任意玩家在对局结束后自动上传合法范围的新战绩（无需登录账号）
drop policy if exists "public_insert_leaderboards" on public.travel_guess_leaderboards;
create policy "public_insert_leaderboards"
  on public.travel_guess_leaderboards for insert
  with check (
    score >= 0
    and score <= 50000
    and length(trim(player_name)) between 1 and 40
  );

-- 策略 3：仅管理员可更新已有战绩（防止匿名用户篡改他人记录）
drop policy if exists "public_update_leaderboards" on public.travel_guess_leaderboards;
drop policy if exists "editor_update_leaderboards" on public.travel_guess_leaderboards;
create policy "editor_update_leaderboards"
  on public.travel_guess_leaderboards for update
  to authenticated
  using (public.is_travelmap_editor())
  with check (public.is_travelmap_editor());

-- 策略 4：仅管理员可删除记录（防止匿名用户清空榜单）
drop policy if exists "public_delete_leaderboards" on public.travel_guess_leaderboards;
drop policy if exists "editor_delete_leaderboards" on public.travel_guess_leaderboards;
create policy "editor_delete_leaderboards"
  on public.travel_guess_leaderboards for delete
  to authenticated
  using (public.is_travelmap_editor());

