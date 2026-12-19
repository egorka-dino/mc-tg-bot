export const MAX_INPUT_LENGTH = 2000;
export const MAX_WISH_LENGTH = 800;

export function sanitizeText(text, maxLength = MAX_INPUT_LENGTH) {
  if (typeof text !== "string") {
    return "";
  }

  return text
    .replace(/https?:\/\/\S+|www\.\S+/gi, "[ссылка скрыта]")
    .replace(/[^\s@]+@[^\s@]+\.[^\s@]+/g, "[email скрыт]")
    // At least 7 digits, so versions with dates such as "0.18.1 (19" stay readable.
    .replace(/\+?\d[\d\s().-]{6,}\d/g, (match) => (match.replace(/\D/g, "").length >= 7 ? "[номер скрыт]" : match))
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxLength);
}

export function sanitizeGroupText(text, sender, maxLength = MAX_INPUT_LENGTH) {
  const safe = sanitizeText(text, maxLength);
  if (/(?:меня зовут|мо[иёяй] (?:имя|фамилия|адрес|телефон|школа)|я (?:живу|учусь)|домашний адрес|улица\s|школа\s*(?:№|\d))/iu.test(safe)) {
    return "[личные данные скрыты]";
  }
  const names = [sender?.first_name, sender?.last_name, sender?.username]
    .filter((name) => typeof name === "string" && name.trim())
    .map((name) => name.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  const withoutHandles = safe
    .replace(/\b(?:t\.me|telegram\.me)\/\S+/gi, "[ссылка скрыта]")
    .replace(/@[a-z0-9_]+/gi, "[ник скрыт]");
  if (!names.length) return withoutHandles;
  const profileName = new RegExp(`(?<![\\p{L}\\p{N}_])(?:${names.join("|")})(?![\\p{L}\\p{N}_])`, "giu");
  return withoutHandles.replace(profileName, "[имя скрыто]");
}

export function trimTelegramMessage(text) {
  const normalized = text.trim();

  if (normalized.length <= 3900) {
    return normalized;
  }

  return `${normalized.slice(0, 3900 - 3)}...`;
}
