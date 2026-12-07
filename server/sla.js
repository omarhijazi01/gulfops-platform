const formatters = new Map();

function formatter(timezone) {
  if (!formatters.has(timezone)) {
    formatters.set(timezone, new Intl.DateTimeFormat('en-CA', {
      timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
    }));
  }
  return formatters.get(timezone);
}

function parts(date, timezone) {
  return Object.fromEntries(formatter(timezone).formatToParts(date)
    .filter(part => part.type !== 'literal').map(part => [part.type, Number(part.value)]));
}

function localInstant(day, minutes, timezone) {
  const [year, month, date] = day.split('-').map(Number);
  const target = Date.UTC(year, month - 1, date, Math.floor(minutes / 60), minutes % 60);
  let guess = target;
  for (let index = 0; index < 4; index++) {
    const p = parts(new Date(guess), timezone);
    const local = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
    const adjustment = target - local;
    guess += adjustment;
    if (!adjustment) break;
  }
  return guess;
}

function firstDay(date, timezone) {
  const p = parts(date, timezone);
  return new Date(Date.UTC(p.year, p.month - 1, p.day));
}

function windowFor(day, calendar) {
  const label = day.toISOString().slice(0, 10);
  if (!calendar.weekdays.includes(day.getUTCDay()) || calendar.holidays.includes(label)) return null;
  return [
    localInstant(label, calendar.start_minute, calendar.timezone),
    localInstant(label, calendar.end_minute, calendar.timezone),
  ];
}

export function addBusinessMinutes(start, minutes, calendar) {
  let cursor = new Date(start).getTime();
  let remaining = minutes * 60000;
  const day = firstDay(new Date(cursor), calendar.timezone);
  for (let index = 0; index < 1500; index++) {
    const window = windowFor(day, calendar);
    if (window) {
      const beginning = Math.max(window[0], cursor);
      const available = Math.max(0, window[1] - beginning);
      if (remaining <= available) return new Date(beginning + remaining);
      remaining -= available;
    }
    day.setUTCDate(day.getUTCDate() + 1);
  }
  throw new Error('Calendar cannot schedule this SLA target.');
}

export function businessMinutesBetween(start, end, calendar) {
  const from = new Date(start).getTime();
  const to = new Date(end).getTime();
  if (to <= from) return 0;
  if (!calendar) return (to - from) / 60000;
  let total = 0;
  const day = firstDay(new Date(from), calendar.timezone);
  for (let index = 0; index < 36500; index++) {
    const window = windowFor(day, calendar);
    if (window) total += Math.max(0, Math.min(window[1], to) - Math.max(window[0], from));
    day.setUTCDate(day.getUTCDate() + 1);
    if (localInstant(day.toISOString().slice(0, 10), 0, calendar.timezone) >= to) break;
  }
  return total / 60000;
}

export function validateCalendar(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('A calendar is required.');
  if (!Array.isArray(input.weekdays)) throw new Error('Choose valid working days.');
  if (typeof input.timezone !== 'string' || !input.timezone.trim()) throw new Error('Choose a valid timezone.');
  const weekdays = [...new Set(input.weekdays)];
  if (!weekdays.length || weekdays.some(day => !Number.isInteger(day) || day < 0 || day > 6)) {
    throw new Error('Choose at least one valid working day.');
  }
  formatter(input.timezone).format(new Date());
  if (!Number.isInteger(input.start_minute) || !Number.isInteger(input.end_minute) ||
      input.start_minute < 360 || input.end_minute > 1320 || input.end_minute <= input.start_minute) {
    throw new Error('Support hours must be between 06:00 and 22:00 with an end after the start.');
  }
  if (!Array.isArray(input.holidays) || input.holidays.length > 366 ||
      input.holidays.some(day => typeof day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(day) ||
        Number.isNaN(Date.parse(day)) || new Date(day).toISOString().slice(0, 10) !== day)) {
    throw new Error('Use valid YYYY-MM-DD holiday dates.');
  }
  return { ...input, weekdays };
}

export function slaState(ticket, now = Date.now()) {
  const responseEnd = ticket.responded ? Date.parse(ticket.responded) : now;
  const resolutionEnd = ticket.resolved ? Date.parse(ticket.resolved) : now;
  return {
    response: responseEnd > Date.parse(ticket.response_due) ? 'Breached' :
      ticket.responded ? 'Met' : Date.parse(ticket.response_due) - now <= 3600000 ? 'At risk' : 'On track',
    resolution: resolutionEnd > Date.parse(ticket.due) ? 'Breached' :
      ticket.resolved ? 'Met' : Date.parse(ticket.due) - now <= 3600000 ? 'At risk' : 'On track',
  };
}
