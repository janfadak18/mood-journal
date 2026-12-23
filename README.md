# Mood Journal

A private mood journal that runs in the browser and can be added to an iPhone's Home Screen.
Entries stay on the device unless you log in. If you do, they are encrypted on the device before
being copied to the cloud, using a recovery key that only you have. This is a personal tool, not medical advice.

To try it on a computer with Node installed, run `node server.mjs` and open http://localhost:8080.

After changing any file, increase `VERSION` in `sw.js` before publishing.
