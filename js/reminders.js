// REMINDERS: writes a calendar file (.ics), a format that Calendar apps understand.
import { addDays, dateText, timeText } from './helpers.js';

export function reminderFile(times, now = new Date()) {
  const stamp = now.toISOString().replace(/[-:]|\.\d+/g, ''); // the format calendars expect
  const events = [...new Set(times)].sort().flatMap((time) => {
    // Start today if that time is still to come, otherwise tomorrow.
    const day = time > timeText(now) ? dateText(now) : addDays(dateText(now), 1);
    return [
      'BEGIN:VEVENT',
      `UID:check-in-${time.replace(':', '')}@mood-journal`, // same time = same name, which helps avoid doubles
      `DTSTAMP:${stamp}`,
      `DTSTART:${day.replaceAll('-', '')}T${time.replace(':', '')}00`, // no time zone, so 8 pm is 8 pm wherever you are
      'DURATION:PT5M',
      'RRULE:FREQ=DAILY',
      'SUMMARY:Time to check in', // kept vague, as others may see it on your lock screen
      'TRANSP:TRANSPARENT', // don't mark you as busy
      'BEGIN:VALARM',
      'ACTION:DISPLAY',
      'DESCRIPTION:Time to check in',
      'TRIGGER:PT0M',
      'END:VALARM',
      'END:VEVENT',
    ];
  });
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Mood Journal//EN', ...events, 'END:VCALENDAR', ''].join('\r\n');
}
