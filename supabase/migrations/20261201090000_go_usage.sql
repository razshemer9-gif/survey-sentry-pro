-- GO (AI voice filling): one row per call to the AI provider.
--
-- Counts only: who, when, which model, how many seconds of audio or tokens,
-- and what the provider said is left of its limits. The words spoken and the
-- findings written are never stored here — they live in the report itself.
--
-- Written only by the go-assistant Edge Function (service role). An account
-- reads its own rows; owners and admins read everyone's.
-- Rollback: DROP FUNCTION public.go_usage_summary(integer); DROP TABLE public.go_usage;

CREATE TABLE IF NOT EXISTS public.go_usage (
  id                 BIGSERIAL PRIMARY KEY,
  user_id            UUID        NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  kind               TEXT        NOT NULL CHECK (kind IN ('transcribe', 'extract')),
  status             TEXT        NOT NULL CHECK (status IN ('ok', 'rate_limited', 'error')),
  model              TEXT,
  request_id         TEXT,
  audio_seconds      NUMERIC,
  prompt_tokens      INTEGER,
  completion_tokens  INTEGER,
  total_tokens       INTEGER,
  remaining_requests INTEGER,
  remaining_tokens   INTEGER,
  limit_requests     INTEGER,
  limit_tokens       INTEGER,
  latency_ms         INTEGER,
  error_code         TEXT,
  structured         BOOLEAN
);

CREATE INDEX IF NOT EXISTS go_usage_user_created_idx ON public.go_usage (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS go_usage_created_idx ON public.go_usage (created_at DESC);

ALTER TABLE public.go_usage ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "go usage: own rows" ON public.go_usage;
CREATE POLICY "go usage: own rows" ON public.go_usage
  FOR SELECT USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "go usage: admins read all" ON public.go_usage;
CREATE POLICY "go usage: admins read all" ON public.go_usage
  FOR SELECT USING (public.get_current_user_role() IN ('owner', 'admin'));

-- No INSERT/UPDATE/DELETE policy: only the service role writes.

-- The admin panel's numbers, computed in the database rather than by pulling
-- every row to a phone. Raises for anyone who is not an owner or an admin.
CREATE OR REPLACE FUNCTION public.go_usage_summary(p_hours INTEGER DEFAULT 24)
RETURNS JSON
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
STABLE
AS $$
DECLARE
  since TIMESTAMPTZ := now() - make_interval(hours => GREATEST(1, LEAST(p_hours, 24 * 31)));
  result JSON;
BEGIN
  -- COALESCE: no profile means no role, and NULL NOT IN (...) would let it through.
  IF COALESCE(public.get_current_user_role(), '') NOT IN ('owner', 'admin') THEN
    RAISE EXCEPTION 'permission denied';
  END IF;

  SELECT json_build_object(
    'since', since,
    'transcriptions', COUNT(*) FILTER (WHERE kind = 'transcribe' AND status = 'ok'),
    'audio_seconds', COALESCE(SUM(audio_seconds) FILTER (WHERE kind = 'transcribe' AND status = 'ok'), 0),
    'extractions', COUNT(*) FILTER (WHERE kind = 'extract' AND status = 'ok'),
    'tokens', COALESCE(SUM(total_tokens) FILTER (WHERE kind = 'extract'), 0),
    'rate_limited', COUNT(*) FILTER (WHERE status = 'rate_limited'),
    'errors', COUNT(*) FILTER (WHERE status = 'error'),
    'avg_extract_ms', ROUND(AVG(latency_ms) FILTER (WHERE kind = 'extract' AND status = 'ok')),
    'last_extract', (
      SELECT json_build_object('at', created_at, 'remaining_requests', remaining_requests,
                               'remaining_tokens', remaining_tokens, 'limit_requests', limit_requests,
                               'limit_tokens', limit_tokens)
      FROM public.go_usage WHERE kind = 'extract' AND remaining_requests IS NOT NULL
      ORDER BY created_at DESC LIMIT 1
    ),
    'last_transcribe', (
      SELECT json_build_object('at', created_at, 'remaining_requests', remaining_requests,
                               'limit_requests', limit_requests)
      FROM public.go_usage WHERE kind = 'transcribe' AND remaining_requests IS NOT NULL
      ORDER BY created_at DESC LIMIT 1
    ),
    'by_user', COALESCE((
      SELECT json_agg(u ORDER BY u.extractions DESC, u.audio_seconds DESC)
      FROM (
        SELECT g.user_id,
               COALESCE(p.full_name, p.email) AS name,
               COUNT(*) FILTER (WHERE g.kind = 'extract' AND g.status = 'ok') AS extractions,
               COALESCE(SUM(g.audio_seconds) FILTER (WHERE g.kind = 'transcribe' AND g.status = 'ok'), 0) AS audio_seconds,
               COALESCE(SUM(g.total_tokens), 0) AS tokens
        FROM public.go_usage g
        LEFT JOIN public.profiles p ON p.user_id = g.user_id
        WHERE g.created_at >= since
        GROUP BY g.user_id, p.full_name, p.email
      ) u
    ), '[]'::json)
  )
  INTO result
  FROM public.go_usage
  WHERE created_at >= since;

  RETURN result;
END;
$$;

REVOKE ALL ON FUNCTION public.go_usage_summary(INTEGER) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.go_usage_summary(INTEGER) TO authenticated;
