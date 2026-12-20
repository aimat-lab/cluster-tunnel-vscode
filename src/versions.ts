/** Compares the release part only, so `0.9.0.dev1` counts as `0.9.0`; a version it can't read is never older. */
export function isOlder(version: string, minimum: string): boolean {
  const release = (text: string) => /^(\d+)\.(\d+)\.(\d+)/.exec(text)?.slice(1).map(Number);
  const [have, need] = [release(version), release(minimum)];
  if (!have || !need) {
    return false;
  }
  for (let index = 0; index < need.length; index++) {
    if (have[index] !== need[index]) {
      return have[index] < need[index];
    }
  }
  return false;
}
