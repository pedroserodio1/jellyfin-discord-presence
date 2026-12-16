// Pure logic: pick the session, build the activity and decide whether it changed.
// Nothing here does I/O, which is why the tests cover it.

/** Subset of BaseItemDto (Jellyfin 12.4) used by the app. */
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

/** Subset of SessionInfoDto (Jellyfin 12.4) used by the app. */
export interface Session {
  Id?: string | null;
  UserName?: string | null;
  LastActivityDate?: string;
  NowPlayingItem?: Item | null;
  PlayState?: { PositionTicks?: number | null; IsPaused?: boolean } | null;
}

/** What is shown on Discord. Timestamps in ms. */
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

export const DEFAULT_IMAGE = "jellyfin"; // assets uploaded to the Discord application
export const PLAY_IMAGE = "play"; // small icons in the corner of the poster (assets/)
export const PAUSE_IMAGE = "pause";
export const SEEK_TOLERANCE_MS = 15_000; // Jellyfin only updates the position every ~10s
const TICKS_PER_MS = 10_000;
const VIDEO_TYPES = new Set(["Movie", "Episode"]);

/**
 * Picks the user's session that started playing most recently.
 * The API does not say when playback started, so `starts` records when the app first
 * saw each session+item pair (and is updated here). Ties, as on app startup, go to
 * the most recent LastActivityDate.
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

/** Builds the "Watching" activity for a movie or episode. */
export function toActivity(session: Session, now: number, cover?: string): Activity {
  const item = session.NowPlayingItem!;
  const paused = session.PlayState?.IsPaused ?? false;

  let details: string;
  let state: string | undefined;
  if (item.Type === "Episode") {
    details = item.SeriesName || item.Name || "Episode";
    state = [episodeCode(item), item.Name].filter(Boolean).join(" — ") || undefined;
  } else {
    details = item.ProductionYear ? `${item.Name} (${item.ProductionYear})` : item.Name || "Movie";
  }
  const activity: Activity = {
    details: clip(details),
    state: state && clip(state),
    largeImage: cover ?? DEFAULT_IMAGE,
    largeText: clip(details),
    smallImage: paused ? PAUSE_IMAGE : PLAY_IMAGE,
    smallText: paused ? "Paused" : "Playing",
  };

  if (!paused) {
    activity.start = Math.round(now - (session.PlayState?.PositionTicks ?? 0) / TICKS_PER_MS);
    if (item.RunTimeTicks) activity.end = Math.round(activity.start + item.RunTimeTicks / TICKS_PER_MS);
  }
  return activity;
}

/** True if `next` is worth sending to Discord, given the last one sent. */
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
  const season = item.ParentIndexNumber == null ? "" : `S${item.ParentIndexNumber}`;
  return [season, ep].filter(Boolean).join(" · ");
}

/** Discord accepts 2 to 128 characters in details/state. */
function clip(text: string): string {
  const t = text.length > 128 ? `${text.slice(0, 127)}…` : text;
  return t.length < 2 ? `${t}⠀` : t; // blank character that Discord does not trim
}
