import type { Command } from '../sim/state.ts';

/**
 * Tap or click to act; hold and drag to keep steering. Touch, mouse and pen all arrive as
 * pointer events. `resolve` turns a client pixel into the command a tap there means:
 * walk to the floor, engage an enemy, throw what is in hand, or pour salt. It returns
 * null when the tap means nothing new (salt on a tile already salted).
 */
export function attachPointer(
  canvas: HTMLCanvasElement,
  resolve: (clientX: number, clientY: number, dragging: boolean) => Command | null,
  emit: (command: Command) => void,
  onGesture: () => void,
): void {
  let steering: number | null = null;
  canvas.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    onGesture();
    const command = resolve(e.clientX, e.clientY, false);
    if (command) emit(command);
    // A walk follows the finger, and so does salt being poured; a strike or a throw is one deliberate tap.
    steering = command === null || command.type === 'walkTo' || command.type === 'salt' ? e.pointerId : null;
    if (steering !== null) canvas.setPointerCapture(e.pointerId);
    e.preventDefault();
  });
  canvas.addEventListener('pointermove', (e) => {
    if (e.pointerId !== steering) return;
    const command = resolve(e.clientX, e.clientY, true);
    if (command) emit(command);
  });
  const release = (e: PointerEvent): void => {
    if (e.pointerId === steering) steering = null;
  };
  canvas.addEventListener('pointerup', release);
  canvas.addEventListener('pointercancel', release);
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
}
