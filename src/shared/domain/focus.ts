import type { FocusSession } from './types';

export function computeFocusElapsedSeconds(session: FocusSession, nowUtcMs: number): number {
  const startMs = Date.parse(session.startedAt);
  if (Number.isNaN(startMs)) return session.actualSeconds;

  if (session.status === 'completed' || session.status === 'cancelled') {
    return session.actualSeconds;
  }

  const effectiveEndMs =
    session.status === 'paused' && session.pausedAt ? Date.parse(session.pausedAt) : nowUtcMs;

  const grossSeconds = Math.max(0, Math.floor((effectiveEndMs - startMs) / 1000));
  return Math.max(0, grossSeconds - session.accumulatedPausedSeconds);
}

export function computeFocusRemainingSeconds(session: FocusSession, nowUtcMs: number): number {
  const plannedSeconds = Math.max(60, session.plannedMinutes * 60);
  const elapsed = computeFocusElapsedSeconds(session, nowUtcMs);
  return Math.max(0, plannedSeconds - elapsed);
}

export function formatDurationClock(totalSeconds: number): string {
  const clamped = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(clamped / 60);
  const secs = clamped % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}
