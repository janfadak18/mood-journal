// STATS: the sums behind the calendar and dashboard. Nothing here touches the screen.
import { addDays, asDate } from './helpers.js';

export const average = (numbers) => numbers.reduce((total, n) => total + n, 0) / numbers.length;
export const averageMood = (entries) => average(entries.map((e) => e.mood));
export const oneDecimal = (n) => Number(n.toFixed(1));

export function groupByDate(entries) {
  const groups = new Map();
  for (const e of entries) groups.set(e.date, [...(groups.get(e.date) ?? []), e]);
  return groups;
}

// The Monday on or before a date.
export const weekStart = (date) => addDays(date, -((asDate(date).getDay() + 6) % 7));

export const between = (entries, from, to) => entries.filter((e) => e.date >= from && e.date <= to);

// One mood per day, so a day with five check-ins counts the same as a day with one.
export function dailyMoods(entries) {
  return [...groupByDate(entries)]
    .map(([date, list]) => ({ date, mood: averageMood(list) }))
    .sort((a, b) => a.date.localeCompare(b.date));
}

// One result per week. A week with no check-ins gets null, which is not the same as zero.
export function weeklyMoods(days, from, weeks) {
  return Array.from({ length: weeks }, (_, i) => {
    const start = addDays(from, i * 7);
    const inWeek = days.filter((d) => weekStart(d.date) === start);
    return { start, days: inWeek.length, mood: inWeek.length ? average(inWeek.map((d) => d.mood)) : null };
  });
}

// How many different days each symptom was recorded on, most common first.
export function symptomDays(entries) {
  const dates = new Map();
  for (const e of entries) {
    for (const name of Object.keys(e.symptoms)) dates.set(name, (dates.get(name) ?? new Set()).add(e.date));
  }
  return [...dates]
    .map(([name, set]) => ({ name, days: set.size }))
    .sort((a, b) => b.days - a.days || a.name.localeCompare(b.name));
}

// Sleep is about one night, so only the day's latest sleep answer counts.
export function averageSleep(entries) {
  const nights = new Map();
  const inOrder = [...entries].sort((a, b) => a.time.localeCompare(b.time));
  for (const e of inOrder) if (e.sleep !== '') nights.set(e.date, Number(e.sleep));
  return nights.size ? average([...nights.values()]) : null;
}

// Add up seconds first and round once at the end, so rounding errors don't build up.
export function meditationTotals(sessions, today) {
  const minutes = (list) => Math.round(list.reduce((total, s) => total + s.seconds, 0) / 60);
  return { week: minutes(between(sessions, weekStart(today), today)), all: minutes(sessions) };
}
