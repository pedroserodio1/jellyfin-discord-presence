import { setTimeout as sleep } from "node:timers/promises";
import { createDiscord } from "./discord.ts";
import { createJellyfin } from "./jellyfin.ts";
import { hasChanged, pickSession, toActivity, type Activity, type Item } from "./presence.ts";
import { tmdbPoster } from "./tmdb.ts";

const POLL_MS = 15_000;

try {
  process.loadEnvFile(new URL("../.env", import.meta.url)); // works from any working directory
} catch {
  // no .env: use the variables already set in the environment
}

function env(name: string, required = true): string {
  const value = process.env[name]?.trim() ?? "";
  if (!value && required) {
    console.error(`Missing ${name} in .env (copy .env.example and see the README).`);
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
let sent: Activity | null | undefined; // undefined = nothing sent on this Discord connection yet

const lastReport = new Map<string, string>();
/** Logs only when a topic's message changes, so it does not repeat every cycle. */
function report(topic: string, message: string) {
  if (lastReport.get(topic) === message) return;
  lastReport.set(topic, message);
  log(`[${topic}] ${message}`);
}

/** With the date, because in the background everything goes to logs/presence.log. */
function log(message: string) {
  console.log(`${new Date().toLocaleString("sv-SE")} ${message}`);
}

const errorMessage = (e: unknown) => (e instanceof Error ? e.message : String(e));

async function cover(item: Item): Promise<string | undefined> {
  if (!config.tmdbToken) return undefined;
  try {
    const isEpisode = item.Type === "Episode";
    const id = isEpisode ? item.SeriesId && (await jellyfin.seriesTmdbId(item.SeriesId)) : item.ProviderIds?.Tmdb;
    const url = id ? await tmdbPoster(isEpisode ? "tv" : "movie", id, config.tmdbToken) : null;
    report("cover", url ? "ok" : `no TMDB poster for "${item.SeriesName ?? item.Name}", using the default image`);
    return url ?? undefined;
  } catch (e) {
    report("cover", `${errorMessage(e)}; using the default image`);
    return undefined;
  }
}

async function tick() {
  let next: Activity | null = null;
  try {
    const now = Date.now();
    const session = pickSession(await jellyfin.sessions(), config.jellyfinUser, starts, now);
    if (session) next = toActivity(session, now, await cover(session.NowPlayingItem!));
    report("jellyfin", "connected");
  } catch (e) {
    report("jellyfin", `${errorMessage(e)}; retrying every ${POLL_MS / 1000}s`);
  }

  try {
    if (!discord.connected) {
      await discord.connect();
      sent = undefined;
      report("discord", "connected");
    }
    // At most one SET_ACTIVITY per cycle, and only when something changed: well below the rate limit.
    if (sent === undefined || hasChanged(sent, next)) {
      await discord.setActivity(next);
      sent = next;
      report("presence", next ? [next.details, next.state, next.smallText].filter(Boolean).join(" — ") : "cleared");
    }
  } catch (e) {
    discord.close();
    report("discord", `${errorMessage(e)}; retrying every ${POLL_MS / 1000}s`);
  }
}

log(`Watching user "${config.jellyfinUser}" on ${config.jellyfinUrl}. Ctrl+C to quit.`);
for (;;) {
  await tick();
  await sleep(POLL_MS);
}
