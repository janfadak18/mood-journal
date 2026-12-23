// A tiny web server for trying the app on this Mac. Only this Mac can reach it.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';

// Only these files are ever handed out.
const FILES = {
  '/': ['index.html', 'text/html'],
  '/style.css': ['style.css', 'text/css'],
  '/js/app.js': ['js/app.js', 'text/javascript'],
  '/js/helpers.js': ['js/helpers.js', 'text/javascript'],
  '/js/calendar.js': ['js/calendar.js', 'text/javascript'],
  '/js/stats.js': ['js/stats.js', 'text/javascript'],
  '/js/charts.js': ['js/charts.js', 'text/javascript'],
  '/js/meditate.js': ['js/meditate.js', 'text/javascript'],
  '/js/bell.js': ['js/bell.js', 'text/javascript'],
  '/js/settings.js': ['js/settings.js', 'text/javascript'],
  '/js/reminders.js': ['js/reminders.js', 'text/javascript'],
  '/js/backup.js': ['js/backup.js', 'text/javascript'],
  '/sw.js': ['sw.js', 'text/javascript'],
  '/manifest.webmanifest': ['manifest.webmanifest', 'application/manifest+json'],
  '/icons/icon-180.png': ['icons/icon-180.png', 'image/png'],
  '/icons/icon-192.png': ['icons/icon-192.png', 'image/png'],
  '/icons/icon-512.png': ['icons/icon-512.png', 'image/png'],
  '/js/account.js': ['js/account.js', 'text/javascript'],
  '/js/cloud.js': ['js/cloud.js', 'text/javascript'],
  '/js/sync.js': ['js/sync.js', 'text/javascript'],
  '/js/secret.js': ['js/secret.js', 'text/javascript'],
  '/js/files.js': ['js/files.js', 'text/javascript'],
  '/js/storage.js': ['js/storage.js', 'text/javascript'],
};

createServer(async (request, response) => {
  const file = FILES[request.url.split('?')[0]];
  if (!file) { response.writeHead(404).end('Not found'); return; }
  try {
    const content = await readFile(new URL(file[0], import.meta.url));
    response.writeHead(200, { 'Content-Type': file[1].startsWith('image/') ? file[1] : `${file[1]}; charset=utf-8`, 'Cache-Control': 'no-store' }).end(content);
  } catch (error) {
    console.error(error);
    response.writeHead(500).end('Could not read the file');
  }
}).listen(8080, '127.0.0.1', () => console.log('Open http://localhost:8080'));
