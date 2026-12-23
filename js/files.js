// FILES: gives you a file, through the share menu on phones or as a download.
import { make } from './helpers.js';

// Returns false if you closed the share menu without choosing anything.
export async function handOver(name, type, text, share) {
  const file = new File([text], name, { type });
  if (share && matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file] });
      return true;
    } catch (error) {
      if (error.name === 'AbortError') return false;
      // Sharing isn't available after all, so fall through to a normal download.
    }
  }
  const link = make('a');
  link.href = URL.createObjectURL(file);
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(link.href), 60000);
  return true;
}
