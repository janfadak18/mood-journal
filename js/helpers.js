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

// ---------- Pebbles: the little mood faces ----------

// Low moods are lilac and blue, middle moods are green and high moods are peach.
const MOOD_COLOURS = ['#a9a4e0', '#b4b3e6', '#bcc3ea', '#bdd3e6', '#bfe0d8', '#cfe6c0', '#e6e6a8', '#f8dc92', '#fbc98a', '#fcb58c'];
export const moodColour = (mood) => MOOD_COLOURS[mood - 1];

// SVG describes a picture as shapes at x and y positions.
export function shape(name, attributes, text = '') {
  const element = document.createElementNS('http://www.w3.org/2000/svg', name);
  for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, value);
  element.textContent = text;
  return element;
}

// The mouth is one curve. Its corners rise and its middle drops as the mood gets better.
export function face(mood) {
  const smile = mood - 5.5; // below zero is a frown
  const corners = 20.5 - smile * 0.6;
  const svg = shape('svg', { viewBox: '0 0 32 32', class: 'face', 'aria-hidden': 'true' });
  svg.append(
    shape('circle', { cx: 16, cy: 16, r: 15.5, fill: moodColour(mood) }),
    shape('circle', { cx: 11, cy: 13, r: 1.7, class: 'eye' }),
    shape('circle', { cx: 21, cy: 13, r: 1.7, class: 'eye' }),
    shape('path', { d: `M10 ${corners}Q16 ${20.5 + smile * 1.4} 22 ${corners}`, class: 'mouth' }));
  return svg;
}
