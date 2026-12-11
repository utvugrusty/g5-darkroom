// Develops frames off the page's thread. Keeps a few decoded frames and every
// film table it has been asked for, so moving a slider only re-runs the film.
import { develop, parseLut } from './film.js';

const images = new Map();     // key -> linear image, most recent last
const luts = new Map();
const KEEP = 8;

async function lutFor(key) {
  if (!luts.has(key)) luts.set(key, parseLut(await (await fetch(`../films/luts/${key}.lut`)).arrayBuffer()));
  return luts.get(key);
}

self.onmessage = async ({ data: m }) => {
  try {
    let img = m.img;
    if (m.key) {
      if (img) { images.delete(m.key); images.set(m.key, img); while (images.size > KEEP) images.delete(images.keys().next().value); }
      else if (images.has(m.key)) { img = images.get(m.key); images.delete(m.key); images.set(m.key, img); }
      else { self.postMessage({ id: m.id, missing: true }); return; }
    }
    const r = develop(img, m.stock, await lutFor(m.stock.key), m.opts);
    self.postMessage({ id: m.id, width: r.width, height: r.height, data: r.data, ev: r.ev }, [r.data.buffer]);
  } catch (e) {
    self.postMessage({ id: m.id, error: String(e && e.stack || e) });
  }
};
