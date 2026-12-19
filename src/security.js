import { timingSafeEqual } from "node:crypto";

export function matchesSecret(actual, expected) {
  if (!actual || !expected) return false;

  const encoder = new TextEncoder();
  const actualBytes = encoder.encode(actual);
  const expectedBytes = encoder.encode(expected);
  return actualBytes.length === expectedBytes.length &&
    timingSafeEqual(actualBytes, expectedBytes);
}
