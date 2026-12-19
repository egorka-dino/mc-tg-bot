import { MAX_INPUT_LENGTH } from "./text.js";

const DEFAULT_BOT_USERNAME = "example_minecraft_bot";
const GROUP_COMMANDS = new Set([
  "/start",
  "/help",
  "/mc",
  "/minecraft",
  "/myid",
  "/wish",
  "/wishes",
  "/clear_wishes",
]);

export function getMessageText(message) {
  const text = message?.text ?? message?.caption;

  if (typeof text !== "string") {
    return "";
  }

  return text.trim().slice(0, MAX_INPUT_LENGTH);
}

export function isGroup(chat) {
  return chat?.type === "group" || chat?.type === "supergroup";
}

export function getChatMode(message, text, botUsername) {
  const chatType = message?.chat?.type;

  if (chatType === "private") {
    return {
      shouldReply: Boolean(text),
      promptText: text,
      reason: "private",
    };
  }

  if (!isGroup(message?.chat)) {
    return {
      shouldReply: false,
      promptText: text,
      reason: "unsupported_chat_type",
    };
  }

  const isReplyToBot =
    message?.reply_to_message?.from?.is_bot &&
    normalizeUsername(message.reply_to_message.from.username) === botUsername;
  const mentionPattern = new RegExp(`(^|[^a-z0-9_@.+-])@${escapeRegExp(botUsername)}(?![a-z0-9_])`, "i");
  const hasMention = mentionPattern.test(text.replace(/(?:https?:\/\/|www\.)\S+/gi, ""));
  const commandMode = getGroupCommandMode(text, botUsername);
  const hasCommandForBot = commandMode.shouldReply;

  if (!isReplyToBot && !hasMention && !hasCommandForBot) {
    return {
      shouldReply: false,
      promptText: text,
      reason: "group_not_addressed_to_bot",
    };
  }

  return {
    shouldReply: Boolean(text),
    promptText: stripBotAddressing(text, botUsername),
    reason: isReplyToBot ? "group_reply_to_bot" : commandMode.reason || "group_mention",
  };
}

function getGroupCommandMode(text, botUsername) {
  const commandMatch = text.match(/^\/([a-z0-9_]+)(?:@([a-z0-9_]+))?\b/i);

  if (!commandMatch) {
    return {
      shouldReply: false,
      reason: "",
    };
  }

  const command = `/${commandMatch[1].toLowerCase()}`;
  const targetUsername = normalizeUsername(commandMatch[2]);

  if (targetUsername) {
    return {
      shouldReply: targetUsername === botUsername,
      reason: targetUsername === botUsername ? "group_command_to_bot" : "",
    };
  }

  return {
    shouldReply: GROUP_COMMANDS.has(command),
    reason: GROUP_COMMANDS.has(command) ? "group_command" : "",
  };
}

function stripBotAddressing(text, botUsername) {
  return text
    .replace(new RegExp(`@${escapeRegExp(botUsername)}\\b`, "gi"), "")
    .trim();
}

export function getBotUsername(env) {
  return normalizeUsername(env.TELEGRAM_BOT_USERNAME || DEFAULT_BOT_USERNAME);
}

function normalizeUsername(username) {
  return String(username || "")
    .replace(/^@/, "")
    .trim()
    .toLowerCase();
}

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
