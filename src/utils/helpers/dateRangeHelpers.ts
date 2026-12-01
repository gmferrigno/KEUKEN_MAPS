import { CalendarDate, today, getLocalTimeZone } from '@internationalized/date';
import moment from 'moment';

export type DateRangeValue = {
  start: CalendarDate;
  end: CalendarDate;
};

export const countInclusiveDays = (start: CalendarDate, end: CalendarDate): number => {
  const a = moment({ year: start.year, month: start.month - 1, day: start.day }).startOf('day');
  const b = moment({ year: end.year, month: end.month - 1, day: end.day }).startOf('day');
  return b.diff(a, 'days') + 1;
};

export const maxEndForOneMonth = (start: CalendarDate): CalendarDate =>
  start.add({ months: 1 }).subtract({ days: 1 });

export const calendarDateToIso = (date: CalendarDate): string =>
  `${date.year}-${String(date.month).padStart(2, '0')}-${String(date.day).padStart(2, '0')}`;

export const isoToCalendarDate = (iso: string): CalendarDate => {
  const m = moment(iso);
  return new CalendarDate(m.year(), m.month() + 1, m.date());
};

export const eachIsoDayInRange = (start: CalendarDate, end: CalendarDate): string[] => {
  const days: string[] = [];
  let cursor = start;
  while (cursor.compare(end) <= 0) {
    days.push(calendarDateToIso(cursor));
    cursor = cursor.add({ days: 1 });
  }
  return days;
};

export type DateRangeValidation =
  | { ok: true; days: string[] }
  | { ok: false; message: string };

export const validateExportDateRange = (
  range: DateRangeValue | null | undefined,
  opts?: { todayDate?: CalendarDate }
): DateRangeValidation => {
  if (!range?.start || !range?.end) {
    return { ok: false, message: 'Seleccioná un rango de fechas' };
  }

  const { start, end } = range;
  if (end.compare(start) < 0) {
    return { ok: false, message: 'La fecha hasta debe ser posterior o igual a desde' };
  }

  const todayDate = opts?.todayDate ?? today(getLocalTimeZone());
  if (end.compare(todayDate) > 0) {
    return { ok: false, message: 'No se puede exportar fechas futuras' };
  }

  const maxEnd = maxEndForOneMonth(start);
  if (end.compare(maxEnd) > 0) {
    return {
      ok: false,
      message: `El rango no puede superar un mes (hasta ${calendarDateToIso(maxEnd)})`,
    };
  }

  return { ok: true, days: eachIsoDayInRange(start, end) };
};
