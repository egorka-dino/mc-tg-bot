import { clearWishes, getWish, loadPendingWishes, updateWish } from "./storage.js";
import { publishWish } from "./github.js";
import { collectWish, WISH_SAVED } from "./wishes.js";
import { isGroup } from "./addressing.js";
import { groupHelp, groupListText } from "./groups.js";

const activeDecisions = new Set();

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

  if (["/wishes", "/approve", "/reject", "/clear_wishes"].includes(parsedCommand.command)) {
    const answer = await handleWishAdmin(env, message, parsedCommand);
    return { handled: true, command: parsedCommand.command, answer };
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
        "Напиши вопрос после /mc или /minecraft. Есть идея для лаунчера или сайта? Напиши /wish и своё пожелание.",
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

async function handleWishCommand(env, message, { args }) {
  let answer = "Напиши пожелание после команды: /wish хочу карту сервера на сайте";
  if (args) {
    try {
      if (await collectWish(env, args, message.from, { explicit: true })) answer = WISH_SAVED;
    } catch {
      console.warn("Explicit wish collection failed");
      answer = "Сейчас не получилось записать пожелание. Попробуй ещё раз через минутку.";
    }
  }
  return { handled: true, command: "/wish", answer };
}

async function handleWishAdmin(env, message, { command, args }) {
  if (!isAdmin(env, message.from?.id)) return "Эта команда доступна только администратору.";
  if (message.chat.type !== "private") return "Напиши эту команду мне в личном чате.";

  if (command === "/wishes") {
    const wishes = await loadPendingWishes(env);
    return wishes.length
      ? "Черновики пожеланий:\n\n" + wishes.map(({ id, project, title, summary }) =>
        `${id} · ${project}\n${title}\n${summary}`).reduce((list, line) => {
        if (list.length + line.length < 3800) return list + line + "\n\n";
        return list;
      }, "").trim()
      : "Пока нет черновиков пожеланий.";
  }

  if (command === "/clear_wishes") {
    if (activeDecisions.size) return "Дождись завершения текущего одобрения.";
    return await clearWishes(env)
      ? "Готово, список пожеланий очищен."
      : "Не получилось очистить пожелания. Попробуй ещё раз через минутку.";
  }

  const match = args.match(/^(\d{23})(?:\s+(launcher|site))?$/u);
  if (!match || (command === "/reject" && match[2])) {
    return command === "/approve"
      ? "Напиши /approve <номер>. Для проекта unknown добавь launcher или site."
      : "Напиши /reject <номер>.";
  }

  const [, id, target] = match;
  if (activeDecisions.has(id)) return "Этот черновик уже обрабатывается.";
  activeDecisions.add(id);
  try {
    const wish = await getWish(env, id);
    if (!wish) return "Черновик не найден. Посмотри номера в /wishes.";
    if (wish.status === "approved") return `Пожелание уже одобрено: ${wish.issueUrl}`;
    if (wish.status === "rejected") return "Пожелание уже отклонено.";

    if (command === "/reject") {
      await updateWish(env, id, { ...wish, status: "rejected" });
      return "Пожелание отклонено.";
    }

    if (wish.project !== "unknown" && target && target !== wish.project) {
      return `В этом черновике уже выбран проект ${wish.project}. Одобри его командой /approve ${id}.`;
    }
    const project = wish.project === "unknown" ? target : wish.project;
    if (!project) return `Укажи проект: /approve ${id} launcher или /approve ${id} site.`;
    if (!env.GITHUB_TOKEN) return "Для публикации пожеланий нужно настроить секрет GITHUB_TOKEN.";

    const issue = await publishWish(env, id, wish, project);
    try {
      await updateWish(env, id, { ...wish, project, status: "approved", issueUrl: issue.url });
    } catch {
      console.warn("Issue published but KV status update failed");
      return `Задача в GitHub: ${issue.url}\nСтатус черновика не обновился. Повтори /approve с тем же проектом.`;
    }
    return issue.duplicate ? `Подходящая задача уже есть: ${issue.url}` : `Создал задачу: ${issue.url}`;
  } catch (error) {
    console.warn("Wish decision failed", error.name);
    return "Не получилось обработать пожелание. Попробуй ещё раз через минутку.";
  } finally {
    activeDecisions.delete(id);
  }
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
