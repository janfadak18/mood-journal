// BELL: makes the sound from scratch, so there is no sound file to download.
let audio;

// Phones only allow sound after a tap, so this runs when you press a button.
export function wakeBell() {
  try {
    // Ask iPhones to play the bell even if the phone is switched to silent.
    if (navigator.audioSession) navigator.audioSession.type = 'playback';
    audio ??= new AudioContext();
    return audio.resume();
  } catch {
    return Promise.resolve(); // no sound available, but the timer still works
  }
}

// A bell is several notes at once. Higher notes are quieter and fade sooner.
const NOTES = [[1, 0.3, 6], [2, 0.12, 4], [2.76, 0.08, 3], [5.4, 0.03, 1.5]]; // pitch, loudness, seconds

function strike(when) {
  for (const [pitch, loudness, seconds] of NOTES) {
    const note = audio.createOscillator();
    const volume = audio.createGain();
    note.frequency.value = 330 * pitch;
    volume.gain.setValueAtTime(0.0001, when);
    volume.gain.exponentialRampToValueAtTime(loudness, when + 0.01);
    volume.gain.exponentialRampToValueAtTime(0.0001, when + seconds);
    note.connect(volume).connect(audio.destination);
    note.start(when);
    note.stop(when + seconds);
  }
}

export async function ring(times = 1) {
  if (!audio) return;
  try {
    await audio.resume();
    for (let i = 0; i < times; i++) strike(audio.currentTime + 0.05 + i * 2.5);
  } catch { /* no sound available */ }
}
