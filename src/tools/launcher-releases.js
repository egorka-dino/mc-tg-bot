// Shared helpers for the launcher release tools: tag normalisation and one cached release list.
import { fetchSourceResult } from "./sources.js";

export const RELEASES = "https://api.github.com/repos/egorka-dino/mc-world-launcher/releases";
export const RELEASE_LIST = `${RELEASES}?per_page=100`;

// "0.8.0", "v0.8.0", "версия 0.18", "0.18" -> { major, minor, patch|null } or null.
export function parseVersion(input) {
  const match = /(\d{1,4})\.(\d{1,4})(?:\.(\d{1,4}))?(?!\d)/.exec(String(input ?? ""));
  if (!match) return null;
  return { major: +match[1], minor: +match[2], patch: match[3] === undefined ? null : +match[3] };
}

export function compareVersions(a, b) {
  return a.major - b.major || a.minor - b.minor || (a.patch ?? 0) - (b.patch ?? 0);
}

// Published releases with a parsed version, newest first.
export async function fetchReleaseList(env) {
  const result = await fetchSourceResult(env, RELEASE_LIST);
  if (result.status !== "ok" || !Array.isArray(result.data)) return { status: "unavailable" };
  const releases = result.data
    .filter((item) => item && typeof item.tag_name === "string" && !item.draft)
    .map((item) => ({ item, version: parseVersion(item.tag_name) }))
    .filter(({ version }) => version)
    .sort((a, b) => compareVersions(b.version, a.version));
  return { status: "ok", releases };
}

// "0.18" without a patch means the newest release of that minor series.
export function newestInSeries(releases, version) {
  return releases.find((entry) => entry.version.major === version.major && entry.version.minor === version.minor);
}
