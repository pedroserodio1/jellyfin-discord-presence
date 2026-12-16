// Lógica pura: escolher a sessão, montar a atividade e decidir se ela mudou.
// Nada aqui faz I/O, por isso é o que os testes cobrem.

/** Subconjunto de BaseItemDto (Jellyfin 12.4) que o app usa. */
export interface Item {
  Id: string;
  Type: string;
  Name?: string | null;
  SeriesName?: string | null;
  SeriesId?: string | null;
  ParentIndexNumber?: number | null;
  IndexNumber?: number | null;
  IndexNumberEnd?: number | null;
  RunTimeTicks?: number | null;
  ProductionYear?: number | null;
  ProviderIds?: Record<string, string | null> | null;
}

/** Subconjunto de SessionInfoDto (Jellyfin 12.4) que o app usa. */
export interface Session {
  Id?: string | null;
  UserName?: string | null;
  LastActivityDate?: string;
  NowPlayingItem?: Item | null;
  PlayState?: { PositionTicks?: number | null; IsPaused?: boolean } | null;
}

/** O que será mostrado no Discord. Timestamps em ms. */
export interface Activity {
  details: string;
  state?: string;
  largeImage: string;
  largeText: string;
  smallImage?: string;
  smallText?: string;
  start?: number;
  end?: number;
}

export const DEFAULT_IMAGE = "jellyfin"; // assets enviados no app do Discord
export const PLAY_IMAGE = "play"; // ícones pequenos no canto da capa (assets/)
export const PAUSE_IMAGE = "pause";
export const SEEK_TOLERANCE_MS = 15_000; // o Jellyfin só atualiza a posição a cada ~10s
const TICKS_PER_MS = 10_000;
const VIDEO_TYPES = new Set(["Movie", "Episode"]);

/**
 * Escolhe a sessão do usuário que começou a tocar por último.
 * A API não informa quando a reprodução começou, então `starts` guarda quando o app
 * viu cada par sessão+item pela primeira vez (e é atualizado aqui). Empate, como na
 * partida do app, é desfeito pelo LastActivityDate mais recente.
 */
export function pickSession(
  sessions: Session[],
  user: string,
  starts: Map<string, number>,
  now: number,
): Session | undefined {
  const wanted = user.toLowerCase();
  const playing = sessions.filter(
    (s) => s.UserName?.toLowerCase() === wanted && s.NowPlayingItem && VIDEO_TYPES.has(s.NowPlayingItem.Type),
  );

  const key = (s: Session) => `${s.Id}:${s.NowPlayingItem!.Id}`;
  const current = new Set(playing.map(key));
  for (const k of starts.keys()) if (!current.has(k)) starts.delete(k);
  for (const k of current) if (!starts.has(k)) starts.set(k, now);

  const activity = (s: Session) => Date.parse(s.LastActivityDate ?? "") || 0;
  return playing.sort((a, b) => starts.get(key(b))! - starts.get(key(a))! || activity(b) - activity(a))[0];
}

/** Monta a atividade "Assistindo" para um filme ou episódio. */
export function toActivity(session: Session, now: number, cover?: string): Activity {
  const item = session.NowPlayingItem!;
  const paused = session.PlayState?.IsPaused ?? false;

  let details: string;
  let state: string | undefined;
  if (item.Type === "Episode") {
    details = item.SeriesName || item.Name || "Episódio";
    state = [episodeCode(item), item.Name].filter(Boolean).join(" — ") || undefined;
  } else {
    details = item.ProductionYear ? `${item.Name} (${item.ProductionYear})` : item.Name || "Filme";
  }
  const activity: Activity = {
    details: clip(details),
    state: state && clip(state),
    largeImage: cover ?? DEFAULT_IMAGE,
    largeText: clip(details),
    smallImage: paused ? PAUSE_IMAGE : PLAY_IMAGE,
    smallText: paused ? "Pausado" : "Reproduzindo",
  };

  if (!paused) {
    activity.start = Math.round(now - (session.PlayState?.PositionTicks ?? 0) / TICKS_PER_MS);
    if (item.RunTimeTicks) activity.end = Math.round(activity.start + item.RunTimeTicks / TICKS_PER_MS);
  }
  return activity;
}

/** True se vale a pena mandar `next` ao Discord, dado o último enviado. */
export function hasChanged(prev: Activity | null, next: Activity | null): boolean {
  if (!prev || !next) return prev !== next;
  if (
    prev.details !== next.details ||
    prev.state !== next.state ||
    prev.largeImage !== next.largeImage ||
    prev.largeText !== next.largeText ||
    prev.smallImage !== next.smallImage
  ) {
    return true;
  }
  return drifted(prev.start, next.start) || drifted(prev.end, next.end);
}

function drifted(a?: number, b?: number): boolean {
  if (a === undefined || b === undefined) return a !== b;
  return Math.abs(a - b) > SEEK_TOLERANCE_MS;
}

function episodeCode(item: Item): string {
  const ep =
    item.IndexNumber == null
      ? ""
      : item.IndexNumberEnd && item.IndexNumberEnd !== item.IndexNumber
        ? `E${item.IndexNumber}-${item.IndexNumberEnd}`
        : `E${item.IndexNumber}`;
  const season = item.ParentIndexNumber == null ? "" : `T${item.ParentIndexNumber}`;
  return [season, ep].filter(Boolean).join(" · ");
}

/** O Discord aceita de 2 a 128 caracteres em details/state. */
function clip(text: string): string {
  const t = text.length > 128 ? `${text.slice(0, 127)}…` : text;
  return t.length < 2 ? `${t}⠀` : t; // caractere em branco que o Discord não descarta
}
