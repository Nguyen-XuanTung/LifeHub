import { addCivilDays, formatCivilDate, getLocalParts } from './recurrence';
import type { Application, TaskPriority, TaskRecurrenceKind } from './types';

export interface QuickCaptureParsed {
  title: string;
  dueDate: string | null;
  dueTime: string | null;
  recurrenceKind: TaskRecurrenceKind;
  recurrenceWeekdays: number[];
  priority: TaskPriority;
  tags: string[];
  matchedAppId: string | null;
  matchedAppName: string | null;
  remindBeforeMinutes: number | null;
  ambiguousDateNote: string | null;
}

const WEEKDAY_TOKENS: Array<{ pattern: RegExp; day: number }> = [
  { pattern: /\b(chu nhat|chủ nhật|cn)\b/i, day: 0 },
  { pattern: /\b(thu hai|thứ hai|thu 2|thứ 2|t2)\b/i, day: 1 },
  { pattern: /\b(thu ba|thứ ba|thu 3|thứ 3|t3)\b/i, day: 2 },
  { pattern: /\b(thu tu|thứ tư|thu 4|thứ 4|t4)\b/i, day: 3 },
  { pattern: /\b(thu nam|thứ năm|thu 5|thứ 5|t5)\b/i, day: 4 },
  { pattern: /\b(thu sau|thứ sáu|thu 6|thứ 6|t6)\b/i, day: 5 },
  { pattern: /\b(thu bay|thứ bảy|thu 7|thứ 7|t7)\b/i, day: 6 },
];

function stripVietnameseTones(input: string): string {
  return input
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D');
}

/**
 * Rule-based Vietnamese task parser. Extracts explicit date, time, recurrence,
 * priority, tags, and linked application without guessing ambiguous dates.
 */
export function parseQuickCaptureText(
  rawInput: string,
  apps: Application[],
  timezone = 'Asia/Ho_Chi_Minh',
  nowUtcMs = Date.now(),
): QuickCaptureParsed {
  let working = rawInput.trim();
  const local = getLocalParts(nowUtcMs, timezone);
  const todayStr = formatCivilDate(local.year, local.month, local.day);
  const tomorrowParts = addCivilDays(local.year, local.month, local.day, 1);
  const tomorrowStr = formatCivilDate(tomorrowParts.year, tomorrowParts.month, tomorrowParts.day);

  // 1. Extract tags (#tag)
  const tags: string[] = [];
  working = working.replace(/#([a-zA-Z0-9_-]{1,30})/g, (_, tag: string) => {
    tags.push(tag.toLowerCase());
    return ' ';
  });

  // 2. Extract priority (!khan, !cao, !thap)
  let priority: TaskPriority = 'normal';
  working = working.replace(/!(khan|khẩn|urgent)/gi, () => {
    priority = 'urgent';
    return ' ';
  });
  working = working.replace(/!(cao|high)/gi, () => {
    priority = 'high';
    return ' ';
  });
  working = working.replace(/!(thap|thấp|low)/gi, () => {
    priority = 'low';
    return ' ';
  });

  // 3. Extract explicit time (e.g. "lúc 19h30", "19:30", "7h sáng", "8h tối")
  let dueTime: string | null = null;
  let periodHint: 'morning' | 'evening' | null = null;
  if (/\b(sáng|sang)\b/i.test(working)) periodHint = 'morning';
  if (/\b(tối|toi|đêm|dem|chiều|chieu)\b/i.test(working)) periodHint = 'evening';

  const timeRegex = /(?:lúc\s+|luc\s+)?(\d{1,2})\s*(?:h|:)\s*(\d{1,2})?(?:\s*(?:phút|phut|p))?(?:\s*(sáng|sang|chiều|chieu|tối|toi))?/i;
  const timeMatch = timeRegex.exec(working);
  if (timeMatch) {
    let hour = Number(timeMatch[1]);
    const minute = timeMatch[2] ? Number(timeMatch[2]) : 0;
    const suffix = (timeMatch[3] ?? '').toLowerCase();
    const effectivePeriod = suffix || periodHint || '';
    if (
      (effectivePeriod.includes('tối') ||
        effectivePeriod.includes('toi') ||
        effectivePeriod.includes('chiều') ||
        effectivePeriod.includes('chieu')) &&
      hour >= 1 &&
      hour <= 11
    ) {
      hour += 12;
    }
    if (hour >= 0 && hour <= 23 && minute >= 0 && minute <= 59) {
      dueTime = `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
      working = working.replace(timeMatch[0], ' ');
    }
  }

  // 4. Extract recurrence
  let recurrenceKind: TaskRecurrenceKind = 'none';
  const recurrenceWeekdays: number[] = [];

  if (/\b(mỗi ngày|moi ngay|hằng ngày|hang ngay|mỗi sáng|moi sang|mỗi tối|moi toi)\b/i.test(working)) {
    recurrenceKind = 'daily';
    working = working.replace(
      /\b(mỗi ngày|moi ngay|hằng ngày|hang ngay|mỗi sáng|moi sang|mỗi tối|moi toi)\b/gi,
      ' ',
    );
  } else if (/\b(ngày trong tuần|ngay trong tuan|thứ 2 đến thứ 6)\b/i.test(working)) {
    recurrenceKind = 'weekdays';
    recurrenceWeekdays.push(1, 2, 3, 4, 5);
    working = working.replace(/\b(ngày trong tuần|ngay trong tuan|thứ 2 đến thứ 6)\b/gi, ' ');
  }

  // 5. Extract explicit date (hôm nay, ngày mai / sáng mai, thứ ...)
  let dueDate: string | null = null;
  let ambiguousDateNote: string | null = null;

  if (/\b(hôm nay|hom nay)\b/i.test(working)) {
    dueDate = todayStr;
    working = working.replace(/\b(hôm nay|hom nay)\b/gi, ' ');
  } else if (/\b(ngày mai|ngay mai|sáng mai|sang mai|tối mai|toi mai|mai)\b/i.test(working)) {
    dueDate = tomorrowStr;
    working = working.replace(/\b(ngày mai|ngay mai|sáng mai|sang mai|tối mai|toi mai)\b/gi, ' ');
  } else {
    for (const wt of WEEKDAY_TOKENS) {
      if (wt.pattern.test(working)) {
        const delta = (wt.day - local.weekday + 7) % 7 || 7;
        const target = addCivilDays(local.year, local.month, local.day, delta);
        dueDate = formatCivilDate(target.year, target.month, target.day);
        if (recurrenceKind === 'none' && /\b(mỗi|moi|hằng|hang)\b/i.test(working)) {
          recurrenceKind = 'weekly';
          recurrenceWeekdays.push(wt.day);
          working = working.replace(/\b(mỗi|moi|hằng|hang)\b/gi, ' ');
        }
        working = working.replace(wt.pattern, ' ');
        break;
      }
    }
  }

  if (dueTime && !dueDate) {
    if (recurrenceKind !== 'none') {
      dueDate = todayStr;
    } else {
      ambiguousDateNote = 'Đã nhận diện giờ; vui lòng chọn ngày thực hiện hoặc giữ trống.';
    }
  }

  if (recurrenceKind !== 'none' && !dueDate) {
    dueDate = todayStr;
  }

  // Cleanup stray filler words left behind by extracted time/date phrases
  working = working
    .replace(/\b(lúc|luc|vào|vao|sáng|sang|tối|toi|chiều|chieu)\b(?=\s*$)/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  // 6. Match linked application by name or alias tag (non-destructive: keeps app name in title)
  const normInput = stripVietnameseTones(rawInput.toLowerCase());
  let matchedAppId: string | null = null;
  let matchedAppName: string | null = null;
  for (const app of apps) {
    const normApp = stripVietnameseTones(app.name.toLowerCase());
    if (normApp.length >= 3 && normInput.includes(normApp)) {
      matchedAppId = app.id;
      matchedAppName = app.name;
      break;
    }
    const tagMatched = app.tags.some((tag) => {
      const normalizedTag = stripVietnameseTones(tag.replace(/[-_]+/g, ' ').toLowerCase()).trim();
      return normalizedTag.length >= 5 && normInput.includes(normalizedTag);
    });
    if (tagMatched) {
      matchedAppId = app.id;
      matchedAppName = app.name;
      break;
    }
  }

  return {
    title: working || rawInput.trim(),
    dueDate,
    dueTime,
    recurrenceKind,
    recurrenceWeekdays,
    priority,
    tags,
    matchedAppId,
    matchedAppName,
    remindBeforeMinutes: dueTime ? 10 : null,
    ambiguousDateNote,
  };
}
