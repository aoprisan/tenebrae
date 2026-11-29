import { Color, WebGLRenderer } from 'three';
import { PALETTE } from './palette.ts';

export interface View {
  resize(width: number, height: number, pixelRatio: number): void;
  frame(): void;
}

/** M0: a canvas cleared to coal. The scene arrives with M1. */
export function createView(canvas: HTMLCanvasElement): View {
  const renderer = new WebGLRenderer({ canvas, antialias: false, alpha: false, powerPreference: 'high-performance' });
  renderer.setClearColor(new Color(PALETTE.coal), 1);
  return {
    resize(width, height, pixelRatio) {
      renderer.setPixelRatio(pixelRatio);
      renderer.setSize(width, height, false);
    },
    frame() {
      renderer.clear();
    },
  };
}
