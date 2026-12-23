// CHARTS: draws with SVG, a way of describing pictures as shapes at x and y positions.
import { make, addDays, daysBetween, shortDate } from './helpers.js';
import { oneDecimal } from './stats.js';

const HEIGHT = 190;
const EDGE = { left: 26, right: 8, top: 12, bottom: 26 };

function shape(name, attributes, text = '') {
  const element = document.createElementNS('http://www.w3.org/2000/svg', name);
  for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, value);
  element.textContent = text;
  return element;
}

// The shared frame: faint lines across, mood numbers at the side, dates below.
function frame(width, from, weeks, lowest) {
  const svg = shape('svg', { width, height: HEIGHT, viewBox: `0 0 ${width} ${HEIGHT}`, class: 'chart' });
  const plotWidth = width - EDGE.left - EDGE.right;
  const bottom = HEIGHT - EDGE.bottom;
  const x = (day) => EDGE.left + (day / (weeks * 7)) * plotWidth;
  const y = (mood) => bottom - ((mood - lowest) / (10 - lowest)) * (bottom - EDGE.top);
  for (const mood of [lowest, 5, 10]) {
    svg.append(
      shape('line', { x1: EDGE.left, x2: width - EDGE.right, y1: y(mood), y2: y(mood), class: 'grid' }),
      shape('text', { x: EDGE.left - 8, y: y(mood) + 4, 'text-anchor': 'end' }, mood),
    );
  }
  for (let week = 0; week < weeks; week += Math.ceil(weeks / 4)) {
    svg.append(shape('text', { x: x(week * 7), y: HEIGHT - 6 }, shortDate(addDays(from, week * 7))));
  }
  return { svg, x, y };
}

// Touch, mouse or arrow keys pick a point, and its details appear above the chart.
function withReadout(svg, name, points, onPick) {
  const readout = make('p', '', 'readout');
  let current;
  const pick = (index) => {
    current = Math.max(0, Math.min(points.length - 1, index));
    readout.textContent = points[current].text;
    svg.setAttribute('aria-valuenow', current + 1);
    svg.setAttribute('aria-valuetext', points[current].text);
    onPick(points[current], current);
  };
  const pickNearest = (event) => {
    const at = event.clientX - svg.getBoundingClientRect().left;
    let nearest = 0;
    points.forEach((p, i) => { if (Math.abs(p.x - at) < Math.abs(points[nearest].x - at)) nearest = i; });
    pick(nearest);
  };
  svg.addEventListener('pointerdown', pickNearest);
  svg.addEventListener('pointermove', pickNearest);
  svg.addEventListener('keydown', (event) => {
    const step = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1 }[event.key];
    if (step) { event.preventDefault(); pick(current + step); }
  });
  const settings = { role: 'slider', tabindex: 0, 'aria-label': name, 'aria-valuemin': 1, 'aria-valuemax': points.length };
  for (const [key, value] of Object.entries(settings)) svg.setAttribute(key, value);
  pick(points.length - 1);
  return [readout, svg];
}

export function moodLine(days, from, weeks, width) {
  const { svg, x, y } = frame(width, from, weeks, 1);
  const points = days.map((d) => {
    const day = daysBetween(from, d.date);
    return { day, x: x(day + 0.5), y: y(d.mood), text: `${shortDate(d.date, true)}: mood ${oneDecimal(d.mood)}` };
  });

  // Only join days that are next to each other. A gap means no check-in,
  // and drawing through it would invent moods you never recorded.
  const joined = (a, b) => a && b && b.day - a.day === 1;
  const path = points.map((p, i) => `${joined(points[i - 1], p) ? 'L' : 'M'}${p.x} ${p.y}`).join('');
  svg.append(shape('path', { d: path, class: 'line' }));
  points.forEach((p, i) => {
    const alone = !joined(points[i - 1], p) && !joined(p, points[i + 1]);
    if (weeks <= 4 || alone) svg.append(shape('circle', { cx: p.x, cy: p.y, r: weeks <= 4 ? 4 : 2.5, class: 'dot' }));
  });

  const guide = shape('line', { y1: EDGE.top, y2: HEIGHT - EDGE.bottom, class: 'guide' });
  const marker = shape('circle', { r: 6, class: 'marker' });
  svg.append(guide, marker);
  return withReadout(svg, 'Mood by day', points, (p) => {
    guide.setAttribute('x1', p.x);
    guide.setAttribute('x2', p.x);
    marker.setAttribute('cx', p.x);
    marker.setAttribute('cy', p.y);
  });
}

export function weekBars(weeksList, from, width) {
  const weeks = weeksList.length;
  const { svg, x, y } = frame(width, from, weeks, 0);
  const slot = x(7) - x(0);
  const barWidth = Math.min(44, slot - Math.max(2, slot * 0.25));
  const bars = [];
  const points = [];
  weeksList.forEach((week, i) => {
    if (week.mood === null) return;
    const middle = x(i * 7) + slot / 2;
    const top = y(week.mood);
    const left = middle - barWidth / 2;
    const r = Math.min(4, barWidth / 2);
    const bar = shape('path', {
      d: `M${left} ${y(0)}V${top + r}q0 ${-r} ${r} ${-r}h${barWidth - 2 * r}q${r} 0 ${r} ${r}V${y(0)}Z`, class: 'bar',
    });
    svg.append(bar);
    if (weeks <= 4) svg.append(shape('text', { x: middle, y: top - 5, 'text-anchor': 'middle', class: 'value' }, oneDecimal(week.mood)));
    bars.push(bar);
    points.push({
      x: middle,
      text: `Week of ${shortDate(week.start)}: average ${oneDecimal(week.mood)}, from ${week.days} ${week.days === 1 ? 'day' : 'days'}`,
    });
  });
  return withReadout(svg, 'Average mood by week', points, (_, index) => {
    bars.forEach((bar, i) => bar.classList.toggle('picked', i === index));
  });
}

// Simple sideways bars: a name, a bar and a number.
export function countBars(items) {
  const list = make('ul', '', 'counts');
  const most = Math.max(...items.map((item) => item.days));
  for (const { name, days } of items) {
    const row = make('li');
    const track = make('div', '', 'track');
    const fill = make('div');
    fill.style.width = `${(days / most) * 100}%`;
    track.append(fill);
    row.append(make('span', name), make('span', `${days} ${days === 1 ? 'day' : 'days'}`), track);
    list.append(row);
  }
  return list;
}

// The same numbers as a table, for anyone who prefers reading to looking.
export function numbersTable(headings, rows) {
  const details = make('details');
  const table = make('table');
  const top = make('tr');
  for (const heading of headings) {
    const cell = make('th', heading);
    cell.scope = 'col';
    top.append(cell);
  }
  table.append(top);
  for (const row of rows) {
    const line = make('tr');
    line.append(...row.map((value) => make('td', value)));
    table.append(line);
  }
  details.append(make('summary', 'See the numbers'), table);
  return details;
}
