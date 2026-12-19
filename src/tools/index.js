import { searchKnowledgeBase } from "./search-knowledge-base.js";
import { saveWishDraft } from "./save-wish-draft.js";
import { getMinecraftVersions } from "./get-minecraft-versions.js";
import { getMinecraftPatchNotes } from "./get-minecraft-patch-notes.js";
import { getLauncherRelease } from "./get-launcher-release.js";
import { listLauncherReleases } from "./list-launcher-releases.js";

const registry = [searchKnowledgeBase, saveWishDraft, getMinecraftVersions, getMinecraftPatchNotes, getLauncherRelease, listLauncherReleases];

export function availableTools(chat) {
  return registry.filter(({ availability }) => availability[chat]);
}

export async function runTool(env, tool, json, context) {
  if (!tool || typeof json !== "string" || json.length > 12_000) return { error: "Инструмент или аргументы недоступны." };
  const started = Date.now();
  try {
    const args = JSON.parse(json);
    const { properties, required = [] } = tool.parameters;
    if (!args || typeof args !== "object" || Array.isArray(args)
      || required.some((name) => !Object.hasOwn(args, name))
      || Object.entries(args).some(([name, value]) => {
        if (!Object.hasOwn(properties, name) || typeof value !== "string") return true;
        const { maxLength, enum: allowed } = properties[name];
        return value.length > (maxLength ?? 40) || (allowed && !allowed.includes(value));
      })) return { error: "Недопустимые аргументы." };
    const result = await tool.handler(env, args, context);
    // Log only metadata: player text and tool arguments stay out of logs.
    console.log("Tool finished", tool.name, Date.now() - started);
    return result;
  } catch {
    console.warn("Tool failed", tool.name, Date.now() - started);
    return { error: "Не удалось выполнить инструмент." };
  }
}
