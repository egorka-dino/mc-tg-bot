import { clearWishes, loadWishes, saveWish } from "./storage.js";
import { isGroup } from "./addressing.js";
import { groupHelp, groupListText } from "./groups.js";
import { MAX_WISH_LENGTH, sanitizeText, trimTelegramMessage } from "./text.js";

export async function handleCommand(env, message, text) {
  const parsedCommand = parseCommand(text);

  if (!parsedCommand) {
    return {
      handled: false,
      command: "",
      answer: "",
    };
  }

  if (parsedCommand.command === "/wish") {
    return handleWishCommand(env, message, parsedCommand);
  }

  if (parsedCommand.command === "/myid") {
    return handleMyIdCommand(message);
  }

  if (parsedCommand.command === "/wishes") {
    return handleListWishesCommand(env, message);
  }

  if (parsedCommand.command === "/clear_wishes") {
    return handleClearWishesCommand(env, message);
  }

  if (parsedCommand.command === "/groups") {
    const answer = message.chat.type !== "private" ? "" :
      isAdmin(env, message.from?.id) ? await groupListText(env) : "Эта команда доступна только администратору.";
    return { handled: true, command: "/groups", answer };
  }

  if (parsedCommand.command === "/start" || parsedCommand.command === "/help") {
    return {
      handled: true,
      command: parsedCommand.command,
      answer: isGroup(message.chat) ? groupHelp(env) :
        "Привет! Я помогу с постройками, крафтом и другими вопросами про Minecraft. " +
        "Напиши вопрос после /mc или /minecraft. Есть идея для сайта? Напиши /wish и своё пожелание.",
    };
  }

  if (parsedCommand.command === "/mc" || parsedCommand.command === "/minecraft") {
    if (parsedCommand.args) return { handled: false, promptText: parsedCommand.args };
    return {
      handled: true,
      command: parsedCommand.command,
      answer: "Напиши вопрос после команды. Например: /mc как построить дом на дереве?",
    };
  }

  return {
    handled: false,
    command: parsedCommand.command,
    answer: "",
  };
}

export function parseCommand(text) {
  const match = text.match(/^\/([a-z0-9_]+)(?:@[a-z0-9_]+)?(?:\s+([\s\S]+))?$/i);

  if (!match) {
    return null;
  }

  return {
    command: `/${match[1].toLowerCase()}`,
    args: String(match[2] || "").trim(),
  };
}

function handleMyIdCommand(message) {
  if (message?.chat?.type !== "private") {
    return {
      handled: true,
      command: "/myid",
      answer: "Напиши /myid мне в личном чате, и я покажу твой Telegram user id.",
    };
  }

  const userId = message?.from?.id;

  return {
    handled: true,
    command: "/myid",
    answer: userId
      ? `Твой Telegram user id: ${userId}`
      : "Не получилось узнать user id из этого сообщения.",
  };
}

async function handleWishCommand(env, message, parsedCommand) {
  const wishText = sanitizeText(parsedCommand.args, MAX_WISH_LENGTH);

  if (!wishText) {
    return {
      handled: true,
      command: parsedCommand.command,
      answer: "Напиши пожелание после команды: /wish хочу карту сервера на сайте",
    };
  }

  const saved = await saveWish(env, message, wishText);

  return {
    handled: true,
    command: parsedCommand.command,
    answer: saved
      ? "Спасибо! Я записал пожелание для сайта и покажу его только администратору."
      : "Сейчас не могу записать пожелание: попробуй еще раз через минутку.",
  };
}

async function handleListWishesCommand(env, message) {
  if (!isAdmin(env, message?.from?.id)) {
    return {
      handled: true,
      command: "/wishes",
      answer: "Эта команда доступна только администратору.",
    };
  }

  if (message?.chat?.type !== "private") {
    return {
      handled: true,
      command: "/wishes",
      answer: "Чтобы пожелания увидел только администратор, напиши эту команду мне в личном чате.",
    };
  }

  const wishes = await loadWishes(env);

  return {
    handled: true,
    command: "/wishes",
    answer: formatWishes(wishes),
  };
}

async function handleClearWishesCommand(env, message) {
  if (!isAdmin(env, message?.from?.id)) {
    return {
      handled: true,
      command: "/clear_wishes",
      answer: "Эта команда доступна только администратору.",
    };
  }

  if (message?.chat?.type !== "private") {
    return {
      handled: true,
      command: "/clear_wishes",
      answer: "Чтобы управлять пожеланиями без лишних глаз, напиши эту команду мне в личном чате.",
    };
  }

  const cleared = await clearWishes(env);

  return {
    handled: true,
    command: "/clear_wishes",
    answer: cleared
      ? "Готово, список пожеланий очищен."
      : "Не получилось очистить пожелания: попробуй еще раз через минутку.",
  };
}

function formatWishes(wishes) {
  if (wishes.length === 0) {
    return "Пока нет сохраненных пожеланий для сайта.";
  }

  const lines = wishes.map((wish, index) => {
    const createdAt = formatWishDate(wish.createdAt);
    const source = wish.fromId ? `, user ${wish.fromId}` : "";

    return `${index + 1}. ${wish.text}\n   ${createdAt}${source}`;
  });

  return trimTelegramMessage(`Пожелания для сайта:\n\n${lines.join("\n\n")}`);
}

function formatWishDate(value) {
  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return "дата неизвестна";
  }

  return date.toISOString().slice(0, 16).replace("T", " ");
}

function isAdmin(env, userId) {
  return getAdminIds(env).has(String(userId || ""));
}

function getAdminIds(env) {
  return new Set(
    String(env.TELEGRAM_ADMIN_IDS || "")
      .split(",")
      .map((value) => value.trim())
      .filter(Boolean),
  );
}
