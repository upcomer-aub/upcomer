// The one nearest-rank percentile used by the app's metrics and by every load and availability tool: the value at position
// ceil(p x n) of the sorted values. 0 when there are no values. The values must already be sorted.
export const percentile = (sorted: number[], fraction: number) =>
  sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil(fraction * sorted.length) - 1))] ?? 0;

// Histogram buckets: the upper bounds in milliseconds. A last bucket holds everything slower.
export const BUCKET_BOUNDS = [5, 10, 20, 30, 50, 75, 100, 150, 200, 300, 400, 500, 650, 800, 1000, 1250, 1500, 2000, 3000, 5000, 10_000];
export const emptyBuckets = () => new Array<number>(BUCKET_BOUNDS.length + 1).fill(0);

export function bucketOf(ms: number) {
  const index = BUCKET_BOUNDS.findIndex(bound => ms <= bound);
  return index === -1 ? BUCKET_BOUNDS.length : index;
}

export function addBuckets(a: number[], b: number[]) {
  return a.map((count, index) => count + (b[index] ?? 0));
}

// The nearest-rank percentile of a histogram: the upper bound of the bucket that holds it, so it is never understated and
// is exact to the width of that bucket. `max` caps it, and stands in for the bound of the last bucket.
export function bucketPercentile(buckets: number[], fraction: number, max: number) {
  const total = buckets.reduce((sum, count) => sum + count, 0);
  if (total === 0) return 0;
  const rank = Math.max(1, Math.ceil(fraction * total));
  let seen = 0;
  for (let index = 0; index < buckets.length; index++) {
    seen += buckets[index];
    if (seen >= rank) return Math.min(BUCKET_BOUNDS[index] ?? max, max);
  }
  return max;
}
