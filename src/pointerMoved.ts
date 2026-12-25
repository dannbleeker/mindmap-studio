/** Whether the mouse itself moved. The browser also sends mouse events when a list opens, filters or scrolls
 *  under a resting mouse, and those must not take the highlight from the keyboard. */
export const pointerMoved = (e: { movementX: number; movementY: number }): boolean =>
  e.movementX !== 0 || e.movementY !== 0;
