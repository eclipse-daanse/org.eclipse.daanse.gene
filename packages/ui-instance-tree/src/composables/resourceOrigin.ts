/**
 * K3: how the tree names the origin of a resource loaded along.
 */

/** The tooltip of a resource loaded along, e.g. „Mitgeladen, weil sales.xmi darauf verweist“ */
export function originTooltip(referrer: string): string {
  const file = referrer.split(/[\\/]/).pop() || referrer
  return `Mitgeladen, weil ${file} darauf verweist`
}
