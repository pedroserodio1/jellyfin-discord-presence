import type { Session } from "./presence.ts";

export function createJellyfin(baseUrl: string, apiKey: string) {
  const seriesTmdb = new Map<string, string | null>();

  async function get<T>(path: string): Promise<T> {
    const res = await fetch(`${baseUrl}${path}`, {
      // O OpenAPI do 12.4 só documenta o header Authorization.
      headers: { Authorization: `MediaBrowser Token="${apiKey}"` },
      signal: AbortSignal.timeout(5_000),
    });
    if (res.status === 401) throw new Error("Jellyfin recusou a API key (401)");
    if (!res.ok) throw new Error(`Jellyfin respondeu ${res.status} em ${path}`);
    return (await res.json()) as T;
  }

  return {
    sessions: () => get<Session[]>("/Sessions"),

    /**
     * BaseItemDto não traz os ids da série, então o episódio precisa buscar a série.
     * Usa a rota de lista: com API key (sem usuário), GET /Items/{id} responde 400 no 12.4.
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
