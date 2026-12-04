import type { CalendarEvent } from './types';

function formatIcsUtc(iso: string): string {
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, '0');
  return (
    `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}T` +
    `${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}${pad(d.getUTCSeconds())}Z`
  );
}

function escapeIcsText(text: string): string {
  return text.replace(/\\/g, '\\\\').replace(/\r?\n/g, '\\n').replace(/,/g, '\\,').replace(/;/g, '\\;');
}

function unescapeIcsText(text: string): string {
  return text.replace(/\\n/g, '\n').replace(/\\,/g, ',').replace(/\\;/g, ';').replace(/\\\\/g, '\\');
}

export function exportEventsToIcs(events: CalendarEvent[]): string {
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//LifeHub//Personal Digital Ecosystem//VI',
    'CALSCALE:GREGORIAN',
  ];

  for (const ev of events) {
    lines.push('BEGIN:VEVENT');
    lines.push(`UID:${ev.id}@lifehub.local`);
    lines.push(`DTSTAMP:${formatIcsUtc(ev.updatedAt)}`);
    lines.push(`DTSTART:${formatIcsUtc(ev.startUtc)}`);
    if (ev.endUtc) {
      lines.push(`DTEND:${formatIcsUtc(ev.endUtc)}`);
    }
    lines.push(`SUMMARY:${escapeIcsText(ev.title)}`);
    if (ev.description) {
      lines.push(`DESCRIPTION:${escapeIcsText(ev.description)}`);
    }
    lines.push('END:VEVENT');
  }

  lines.push('END:VCALENDAR');
  return lines.join('\r\n');
}

function parseIcsDateTime(raw: string): string | null {
  const clean = raw.trim();
  const utcMatch = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/.exec(clean);
  if (utcMatch) {
    const [, y, m, d, hh, mm, ss] = utcMatch;
    return new Date(`${y}-${m}-${d}T${hh}:${mm}:${ss}Z`).toISOString();
  }
  const localMatch = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})$/.exec(clean);
  if (localMatch) {
    const [, y, m, d, hh, mm, ss] = localMatch;
    return new Date(`${y}-${m}-${d}T${hh}:${mm}:${ss}+07:00`).toISOString();
  }
  const dateOnly = /^(\d{4})(\d{2})(\d{2})$/.exec(clean);
  if (dateOnly) {
    const [, y, m, d] = dateOnly;
    return new Date(`${y}-${m}-${d}T00:00:00+07:00`).toISOString();
  }
  return null;
}

export interface ParsedIcsEvent {
  title: string;
  description: string;
  startUtc: string;
  endUtc: string | null;
  allDay: boolean;
}

export function parseIcsEvents(icsText: string): ParsedIcsEvent[] {
  const unfolded = icsText.replace(/\r?\n[ \t]/g, '');
  const lines = unfolded.split(/\r?\n/);
  const results: ParsedIcsEvent[] = [];

  let inEvent = false;
  let title = '';
  let description = '';
  let startUtc: string | null = null;
  let endUtc: string | null = null;
  let allDay = false;

  for (const line of lines) {
    if (line === 'BEGIN:VEVENT') {
      inEvent = true;
      title = '';
      description = '';
      startUtc = null;
      endUtc = null;
      allDay = false;
      continue;
    }
    if (line === 'END:VEVENT') {
      if (inEvent && title && startUtc) {
        results.push({ title, description, startUtc, endUtc, allDay });
      }
      inEvent = false;
      continue;
    }
    if (!inEvent) continue;

    const colonIdx = line.indexOf(':');
    if (colonIdx === -1) continue;
    const keyPart = line.slice(0, colonIdx).toUpperCase();
    const key = keyPart.split(';')[0];
    const value = line.slice(colonIdx + 1);

    if (key === 'SUMMARY') title = unescapeIcsText(value).slice(0, 120);
    if (key === 'DESCRIPTION') description = unescapeIcsText(value).slice(0, 500);
    if (key === 'DTSTART') {
      allDay = /^\d{8}$/.test(value.trim());
      startUtc = parseIcsDateTime(value);
    }
    if (key === 'DTEND') {
      endUtc = parseIcsDateTime(value);
    }
  }

  return results;
}
