// HELPERS: small tools shared by the other files.

// Make a page element. textContent treats what you type as plain text, never as code.
export function make(tag, text = '', className = '') {
  const element = document.createElement(tag);
  element.textContent = text;
  if (className) element.className = className;
  return element;
}

// Opens the privacy page, which is written in index.html.
export const privacyButton = () => button('How your privacy works', () => {
  const page = document.querySelector('#privacy');
  page.showModal();
  page.scrollTop = 0;
}, 'quiet wide');

export function button(text, onClick, className = '') {
  const element = make('button', text, className);
  element.type = 'button';
  element.addEventListener('click', onClick);
  return element;
}

const two = (n) => String(n).padStart(2, '0');
// Dates are saved as text like 2026-12-23, which also sorts in the right order.
export const dateText = (d = new Date()) => `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
export const timeText = (d = new Date()) => `${two(d.getHours())}:${two(d.getMinutes())}`;

// Dates are built at midday, so daylight saving changes can't shift the day.
export const asDate = (text) => new Date(`${text}T12:00`);
export function addDays(text, days) {
  const date = asDate(text);
  date.setDate(date.getDate() + days);
  return dateText(date);
}
export const daysBetween = (from, to) => Math.round((asDate(to) - asDate(from)) / 86400000); // milliseconds in a day
export const shortDate = (text, weekday = false) =>
  asDate(text).toLocaleDateString('en-AU', { day: 'numeric', month: 'short', ...(weekday && { weekday: 'short' }) });

// Low moods are blue, middle moods are pale and high moods are gold.
const MOOD_COLOURS = ['#7fa6da', '#96b5df', '#adc5e4', '#c4d5e9', '#dbe3ea', '#f0e6cd', '#f1dda9', '#f1d486', '#f2cb67', '#f2c14e'];
export const moodColour = (mood) => MOOD_COLOURS[mood - 1];
