import type { Command } from '../sim/state.ts';

/**
 * Tap or click to walk; hold and drag to keep steering. Touch, mouse and pen all arrive
 * as pointer events. `pick` turns a client pixel into a grid position.
 */
export function attachPointer(
  canvas: HTMLCanvasElement,
  pick: (clientX: number, clientY: number) => { x: number; y: number },
  emit: (command: Command) => void,
  onGesture: () => void,
): void {
  let held: number | null = null;
  const walk = (e: PointerEvent): void => {
    const p = pick(e.clientX, e.clientY);
    emit({ type: 'walkTo', x: p.x, y: p.y });
  };
  canvas.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    onGesture();
    held = e.pointerId;
    canvas.setPointerCapture(e.pointerId);
    walk(e);
    e.preventDefault();
  });
  canvas.addEventListener('pointermove', (e) => {
    if (e.pointerId === held) walk(e);
  });
  const release = (e: PointerEvent): void => {
    if (e.pointerId === held) held = null;
  };
  canvas.addEventListener('pointerup', release);
  canvas.addEventListener('pointercancel', release);
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
}
