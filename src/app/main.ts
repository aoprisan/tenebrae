import { registerSW } from 'virtual:pwa-register';
import '../ui/base.css';
import { createView, type View } from '../render/renderer.ts';
import { parseDebugParams } from './params.ts';

const params = parseDebugParams(location.search);

function boot(): void {
  const canvas = document.querySelector<HTMLCanvasElement>('#view');
  if (!canvas) throw new Error('missing #view canvas');

  let view: View | null = null;
  try {
    view = createView(canvas);
  } catch (err) {
    // No WebGL: the page stays coal via CSS. M1 replaces this with a proper message.
    console.error('WebGL unavailable', err);
  }

  const resize = (): void => {
    view?.resize(window.innerWidth, window.innerHeight, 1);
    view?.frame();
  };
  window.addEventListener('resize', resize);
  resize();

  // Visual tests wait for this before taking a screenshot.
  document.documentElement.dataset.ready = '1';
  document.documentElement.dataset.seed = String(params.seed);
}

registerSW({ immediate: true });
boot();
