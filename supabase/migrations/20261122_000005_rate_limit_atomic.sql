-- HP INTERIORS — Atomic rate-limit function (Task 2 / independent review fix).
-- Applies on top of 20261106_000001..000004.
-- The original app-side limiter did read-then-upsert (race condition under concurrency).
-- This provides a single ATOMIC Postgres function that increments the counter and
-- returns whether the request is allowed, safe for serverless/concurrent use.
-- Idempotent: safe to re-run.

create or replace function public.hp_rate_limit(
  p_key text,
  p_limit integer,
  p_window_seconds integer
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_now timestamptz := now();
  v_window_start timestamptz;
  v_count integer;
  v_start timestamptz;
  v_retry_after integer;
  v_ok boolean;
begin
  -- Guard invalid inputs (fail closed: deny)
  if p_limit is null or p_limit < 0 or p_window_seconds is null or p_window_seconds <= 0 then
    return jsonb_build_object('ok', false, 'count', 0, 'retryAfterSec', p_window_seconds);
  end if;

  -- Lock the row for this key (if it exists) to serialize concurrent increments.
  -- INSERT ... ON CONFLICT DO UPDATE performs the atomic read-modify-write.
  insert into public.rate_limits as rl (key, window_start, count, updated_at)
  values (p_key, v_now, 1, v_now)
  on conflict (key) do update
    set count = case
                  when rl.window_start < (v_now - make_interval(secs => p_window_seconds))
                    then 1
                  else rl.count + 1
                end,
        window_start = case
                  when rl.window_start < (v_now - make_interval(secs => p_window_seconds))
                    then v_now
                  else rl.window_start
                end,
        updated_at = v_now
  returning count, window_start into v_count, v_start;

  v_ok := v_count <= p_limit;
  v_retry_after := greatest(0, ceil(extract(epoch from (v_start + make_interval(secs => p_window_seconds) - v_now)))::int);

  return jsonb_build_object(
    'ok', v_ok,
    'count', v_count,
    'retryAfterSec', v_retry_after
  );
end;
$$;

-- Only the service role (server-side) may execute this function.
revoke all on function public.hp_rate_limit(text, integer, integer) from public, anon, authenticated;
grant execute on function public.hp_rate_limit(text, integer, integer) to service_role;

comment on function public.hp_rate_limit(text, integer, integer) is
  'Atomic fixed-window rate-limit increment. Returns {ok,count,retryAfterSec}. Service-role only.';