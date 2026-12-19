import { fetchSourceJson, UNAVAILABLE } from "./sources.js";

const MANIFEST = "https://launchermeta.mojang.com/mc/game/version_manifest_v2.json";
const brief = ({ id, type, releaseTime }) => ({ id, type, releaseTime });

export const getMinecraftVersions = {
  name: "get_minecraft_versions",
  description: "Актуальные версии Minecraft: Java Edition: последний релиз и снапшот с датами и последние версии. Вызывай для вопросов о последней версии и дате выхода.",
  parameters: { type: "object", properties: {}, additionalProperties: false },
  availability: { private: true, group: true },
  async handler(env) {
    const manifest = await fetchSourceJson(env, MANIFEST);
    const versions = manifest?.versions;
    if (!Array.isArray(versions) || !manifest.latest) return UNAVAILABLE;
    const find = (id) => versions.find((version) => version?.id === id);
    const release = find(manifest.latest.release);
    const snapshot = find(manifest.latest.snapshot);
    if (!release) return UNAVAILABLE;
    const recent = (type) => versions.filter((version) => version?.type === type).slice(0, 5).map(brief);
    return {
      latest_release: brief(release),
      latest_snapshot: snapshot ? brief(snapshot) : null,
      recent_releases: recent("release"),
      recent_snapshots: recent("snapshot"),
    };
  },
};
