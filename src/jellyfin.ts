import type { Session } from "./presence.ts";

export function createJellyfin(baseUrl: string, apiKey: string) {
  const seriesTmdb = new Map<string, string | null>();

  async function get<T>(path: string): Promise<T> {
    const res = await fetch(`${baseUrl}${path}`, {
      // The 12.4 OpenAPI only documents the Authorization header.
      headers: { Authorization: `MediaBrowser Token="${apiKey}"` },
      signal: AbortSignal.timeout(5_000),
    });
    if (res.status === 401) throw new Error("Jellyfin rejected the API key (401)");
    if (!res.ok) throw new Error(`Jellyfin returned ${res.status} for ${path}`);
    return (await res.json()) as T;
  }

  return {
    sessions: () => get<Session[]>("/Sessions"),

    /**
     * BaseItemDto has no series provider ids, so an episode has to look up its series.
     * Uses the list route: with an API key (no user), GET /Items/{id} returns 400 on 12.4.
     */
    async seriesTmdbId(seriesId: string): Promise<string | null> {
      if (!seriesTmdb.has(seriesId)) {
        type Page = { Items: { ProviderIds?: Record<string, string | null> | null }[] };
        const { Items } = await get<Page>(`/Items?ids=${encodeURIComponent(seriesId)}&fields=ProviderIds`);
        seriesTmdb.set(seriesId, Items[0]?.ProviderIds?.Tmdb ?? null);
      }
      return seriesTmdb.get(seriesId)!;
    },
  };
}
