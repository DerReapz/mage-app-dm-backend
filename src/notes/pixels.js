// Keep this file identical in the player and DM apps.
// Text Size in Mage Player enlarges the whole page, by `zoom`. A length in the styles then takes
// `zoom` times as many pixels on the screen. Pointers are given in the screen's pixels. So are
// boxes, but older browsers give them in the page's: a length of 1 in the styles is `boxes` there.
export function pixels(el) {
  const zoom = parseFloat(getComputedStyle(document.body).zoom) || 1;
  return { zoom, boxes: Math.abs(el.getBoundingClientRect().width - el.offsetWidth) < 1 ? 1 : zoom };
}
