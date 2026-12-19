export const MAX_INPUT_LENGTH = 2000;
export const MAX_WISH_LENGTH = 800;

export function sanitizeText(text, maxLength = MAX_INPUT_LENGTH) {
  if (typeof text !== "string") {
    return "";
  }

  return text
    .replace(/https?:\/\/\S+|www\.\S+/gi, "[ссылка скрыта]")
    .replace(/[^\s@]+@[^\s@]+\.[^\s@]+/g, "[email скрыт]")
    .replace(/\+?\d[\d\s().-]{6,}\d/g, "[номер скрыт]")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxLength);
}

export function trimTelegramMessage(text) {
  const normalized = text.trim();

  if (normalized.length <= 3900) {
    return normalized;
  }

  return `${normalized.slice(0, 3900 - 3)}...`;
}
