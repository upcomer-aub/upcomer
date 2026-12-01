import { describe, expect, it } from "vitest";
import { addBuckets, BUCKET_BOUNDS, bucketOf, bucketPercentile, emptyBuckets, percentile } from "@/lib/metrics/percentile";

describe("nearest-rank percentile", () => {
  const hundred = Array.from({ length: 100 }, (_, index) => index + 1);
  it.each([[0.5, 50], [0.95, 95], [0.99, 99], [1, 100], [0, 1]])("p%s of 1 to 100 is %s", (fraction, value) => {
    expect(percentile(hundred, fraction)).toBe(value);
  });
  it("takes a real value, never one in between", () => expect(percentile([10, 1000], 0.5)).toBe(10));
  it("handles one value and none", () => {
    expect(percentile([7], 0.95)).toBe(7);
    expect(percentile([], 0.95)).toBe(0);
  });
});

describe("histogram", () => {
  const fill = (values: number[]) => values.reduce((buckets, ms) => {
    buckets[bucketOf(ms)]++;
    return buckets;
  }, emptyBuckets());

  it("puts a value on a bound into that bound's bucket, and slower ones in the last", () => {
    expect(BUCKET_BOUNDS[bucketOf(500)]).toBe(500);
    expect(BUCKET_BOUNDS[bucketOf(500.1)]).toBe(650);
    expect(bucketOf(60_000)).toBe(BUCKET_BOUNDS.length);
  });
  it("never understates a percentile and stays inside the bucket", () => {
    const values = Array.from({ length: 1000 }, (_, index) => index + 1);
    for (const fraction of [0.5, 0.95, 0.99]) {
      const exact = percentile(values, fraction), estimate = bucketPercentile(fill(values), fraction, 1000);
      expect(estimate).toBeGreaterThanOrEqual(exact);
      expect(bucketOf(estimate)).toBe(bucketOf(exact));
    }
  });
  it("is capped by the slowest value", () => {
    expect(bucketPercentile(fill([410]), 0.95, 410)).toBe(410);
    expect(bucketPercentile(fill([45_000]), 0.95, 45_000)).toBe(45_000);
    expect(bucketPercentile(emptyBuckets(), 0.95, 0)).toBe(0);
  });
  it("merges minutes by adding, where averaging percentiles would be wrong", () => {
    const quiet = fill([1000]), busy = fill(new Array(99).fill(4));
    expect(bucketPercentile(addBuckets(quiet, busy), 0.95, 1000)).toBe(5);
  });
});
