const posters = new Map<string, string | null>();

/** Public TMDB poster URL, or null if the title has no poster. */
export async function tmdbPoster(kind: "movie" | "tv", id: string, token: string): Promise<string | null> {
  const key = `${kind}/${id}`;
  if (!posters.has(key)) {
    const res = await fetch(`https://api.themoviedb.org/3/${key}`, {
      headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
      signal: AbortSignal.timeout(5_000),
    });
    if (res.status === 401) throw new Error("TMDB rejected the token (401). Use the 'API Read Access Token'.");
    if (res.status === 404) {
      posters.set(key, null);
    } else if (!res.ok) {
      throw new Error(`TMDB returned ${res.status}`); // not cached: retried next cycle
    } else {
      const { poster_path } = (await res.json()) as { poster_path?: string | null };
      posters.set(key, poster_path ? `https://image.tmdb.org/t/p/w500${poster_path}` : null);
    }
  }
  return posters.get(key)!;
}
