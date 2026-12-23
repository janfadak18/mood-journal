// CALENDAR: works out one month and draws it as a grid of day buttons.
import { make, button, dateText, moodColour } from './helpers.js';
import { averageMood, groupByDate, oneDecimal } from './stats.js';

// month is any date in the month to draw. onPick runs when a day is tapped.
export function monthGrid(month, entries, selected, onPick) {
  const year = month.getFullYear();
  const index = month.getMonth();
  const daysInMonth = new Date(year, index + 1, 0).getDate(); // "day 0" of next month = last day of this one
  const blanksBefore = (new Date(year, index, 1).getDay() + 6) % 7; // weeks start on Monday

  const byDate = groupByDate(entries);

  const grid = make('div', '', 'month');
  for (const name of ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']) {
    const heading = make('span', name, 'weekday');
    heading.setAttribute('aria-hidden', 'true'); // each day button already says its weekday
    grid.append(heading);
  }

  for (let day = 1; day <= daysInMonth; day++) {
    const date = new Date(year, index, day);
    const text = dateText(date);
    const dayEntries = byDate.get(text) ?? [];
    const b = button('', () => onPick(text), 'day');
    b.append(make('span', day));
    b.dataset.date = text;
    b.disabled = text > dateText();
    b.setAttribute('aria-pressed', text === selected);
    if (text === dateText()) b.setAttribute('aria-current', 'date');
    if (day === 1) b.style.gridColumnStart = blanksBefore + 1;

    let label = date.toLocaleDateString('en-AU', { weekday: 'long', day: 'numeric', month: 'long' });
    if (dayEntries.length) {
      // A day can have several check-ins, so its colour comes from their average.
      const average = averageMood(dayEntries);
      const shown = oneDecimal(average);
      b.classList.add('filled');
      b.style.setProperty('--mood', moodColour(Math.round(average)));
      b.append(make('small', shown));
      label += `, mood ${shown} out of 10`;
    }
    b.setAttribute('aria-label', label);
    grid.append(b);
  }
  return grid;
}
