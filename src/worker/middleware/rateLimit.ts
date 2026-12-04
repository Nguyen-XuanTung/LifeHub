export async function checkRateLimit(
  db: D1Database,
  bucketKey: string,
  maxRequests: number,
  windowMs: number,
  nowMs = Date.now(),
): Promise<{ allowed: boolean; remaining: number; retryAfterSeconds: number }> {
  const existing = await db
    .prepare('SELECT window_start_ms, count FROM rate_limits WHERE bucket_key = ?')
    .bind(bucketKey)
    .first<{ window_start_ms: number; count: number }>();

  if (!existing || nowMs - existing.window_start_ms >= windowMs) {
    await db
      .prepare(
        `INSERT INTO rate_limits (bucket_key, window_start_ms, count)
         VALUES (?, ?, 1)
         ON CONFLICT(bucket_key) DO UPDATE SET window_start_ms = excluded.window_start_ms, count = 1`,
      )
      .bind(bucketKey, nowMs)
      .run();
    return { allowed: true, remaining: maxRequests - 1, retryAfterSeconds: 0 };
  }

  if (existing.count >= maxRequests) {
    const retryAfterSeconds = Math.max(1, Math.ceil((existing.window_start_ms + windowMs - nowMs) / 1000));
    return { allowed: false, remaining: 0, retryAfterSeconds };
  }

  await db
    .prepare('UPDATE rate_limits SET count = count + 1 WHERE bucket_key = ?')
    .bind(bucketKey)
    .run();

  return {
    allowed: true,
    remaining: Math.max(0, maxRequests - (existing.count + 1)),
    retryAfterSeconds: 0,
  };
}

export async function peekRateLimit(
  db: D1Database,
  bucketKey: string,
  maxRequests: number,
  windowMs: number,
  nowMs = Date.now(),
): Promise<{ allowed: boolean; remaining: number; retryAfterSeconds: number }> {
  const existing = await db
    .prepare('SELECT window_start_ms, count FROM rate_limits WHERE bucket_key = ?')
    .bind(bucketKey)
    .first<{ window_start_ms: number; count: number }>();

  if (!existing || nowMs - existing.window_start_ms >= windowMs) {
    return { allowed: true, remaining: maxRequests, retryAfterSeconds: 0 };
  }

  if (existing.count >= maxRequests) {
    const retryAfterSeconds = Math.max(
      1,
      Math.ceil((existing.window_start_ms + windowMs - nowMs) / 1000),
    );
    return { allowed: false, remaining: 0, retryAfterSeconds };
  }

  return {
    allowed: true,
    remaining: Math.max(0, maxRequests - existing.count),
    retryAfterSeconds: 0,
  };
}

export async function resetRateLimit(db: D1Database, bucketKey: string): Promise<void> {
  await db.prepare('DELETE FROM rate_limits WHERE bucket_key = ?').bind(bucketKey).run();
}
