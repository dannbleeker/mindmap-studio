/** Whether all of the given topics that are on the canvas are faded, as what is drawn around them is then. */
export function fadedIn(
  nodes: readonly { id: string; hidden?: boolean; data: { dimmed?: unknown } }[],
): (ids: readonly string[]) => boolean {
  const bright = new Set(nodes.filter((n) => !n.hidden && !n.data.dimmed).map((n) => n.id));
  return (ids) => !ids.some((id) => bright.has(id));
}
