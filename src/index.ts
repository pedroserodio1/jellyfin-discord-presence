import { setTimeout as sleep } from "node:timers/promises";
import { createDiscord } from "./discord.ts";
import { createJellyfin } from "./jellyfin.ts";
import { hasChanged, pickSession, toActivity, type Activity, type Item } from "./presence.ts";
import { tmdbPoster } from "./tmdb.ts";

const POLL_MS = 15_000;

try {
  process.loadEnvFile(new URL("../.env", import.meta.url)); // independe da pasta de onde foi chamado
} catch {
  // sem .env: usa as variáveis já definidas no ambiente
}

function env(name: string, required = true): string {
  const value = process.env[name]?.trim() ?? "";
  if (!value && required) {
    console.error(`Faltou ${name} no .env (copie o .env.example e veja o README).`);
    process.exit(1);
  }
  return value;
}

const config = {
  jellyfinUrl: env("JELLYFIN_URL").replace(/\/+$/, ""),
  jellyfinApiKey: env("JELLYFIN_API_KEY"),
  jellyfinUser: env("JELLYFIN_USER"),
  discordClientId: env("DISCORD_CLIENT_ID"),
  tmdbToken: env("TMDB_TOKEN", false),
};

const jellyfin = createJellyfin(config.jellyfinUrl, config.jellyfinApiKey);
const discord = createDiscord(config.discordClientId);
const starts = new Map<string, number>();
let sent: Activity | null | undefined; // undefined = nada enviado nesta conexão com o Discord

const lastReport = new Map<string, string>();
/** Loga só quando a mensagem de um assunto muda, para não repetir a cada ciclo. */
function report(topic: string, message: string) {
  if (lastReport.get(topic) === message) return;
  lastReport.set(topic, message);
  log(`[${topic}] ${message}`);
}

/** Com data, porque em segundo plano tudo vai para logs/presence.log. */
function log(message: string) {
  console.log(`${new Date().toLocaleString("pt-BR")} ${message}`);
}

const errorMessage = (e: unknown) => (e instanceof Error ? e.message : String(e));

async function cover(item: Item): Promise<string | undefined> {
  if (!config.tmdbToken) return undefined;
  try {
    const isEpisode = item.Type === "Episode";
    const id = isEpisode ? item.SeriesId && (await jellyfin.seriesTmdbId(item.SeriesId)) : item.ProviderIds?.Tmdb;
    const url = id ? await tmdbPoster(isEpisode ? "tv" : "movie", id, config.tmdbToken) : null;
    report("capa", url ? "ok" : `sem pôster no TMDB para "${item.SeriesName ?? item.Name}", usando a padrão`);
    return url ?? undefined;
  } catch (e) {
    report("capa", `${errorMessage(e)}; usando a imagem padrão`);
    return undefined;
  }
}

async function tick() {
  let next: Activity | null = null;
  try {
    const now = Date.now();
    const session = pickSession(await jellyfin.sessions(), config.jellyfinUser, starts, now);
    if (session) next = toActivity(session, now, await cover(session.NowPlayingItem!));
    report("jellyfin", "conectado");
  } catch (e) {
    report("jellyfin", `${errorMessage(e)}; tentando de novo a cada ${POLL_MS / 1000}s`);
  }

  try {
    if (!discord.connected) {
      await discord.connect();
      sent = undefined;
      report("discord", "conectado");
    }
    // No máximo um SET_ACTIVITY por ciclo, e só quando algo mudou: bem abaixo do rate limit.
    if (sent === undefined || hasChanged(sent, next)) {
      await discord.setActivity(next);
      sent = next;
      report("presença", next ? [next.details, next.state, next.smallText].filter(Boolean).join(" — ") : "limpa");
    }
  } catch (e) {
    discord.close();
    report("discord", `${errorMessage(e)}; tentando de novo a cada ${POLL_MS / 1000}s`);
  }
}

log(`Monitorando o usuário "${config.jellyfinUser}" em ${config.jellyfinUrl}. Ctrl+C para sair.`);
for (;;) {
  await tick();
  await sleep(POLL_MS);
}
