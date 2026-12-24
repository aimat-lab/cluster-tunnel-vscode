/** The full-height area of column `index`, of `count` equal ones that fill the plot. */
export function hoverColumn(index: number, count: number): { left: number; bottom: number; width: number; height: number } {
  const width = 100 / count;
  return { left: width * index, bottom: 0, width, height: 100 };
}
