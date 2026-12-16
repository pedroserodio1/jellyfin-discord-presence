import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_IMAGE, PAUSE_IMAGE, PLAY_IMAGE, hasChanged, pickSession, toActivity, type Activity, type Session } from "../src/presence.ts";

const NOW = Date.parse("2026-12-16T20:00:00Z");
const MIN = 60_000;
const ticks = (ms: number) => ms * 10_000;

const movie: Session = {
  Id: "s-movie",
  UserName: "Alice",
  NowPlayingItem: { Id: "m1", Type: "Movie", Name: "Duna", ProductionYear: 2021, RunTimeTicks: ticks(155 * MIN) },
  PlayState: { PositionTicks: ticks(30 * MIN), IsPaused: false },
};

const episode: Session = {
  Id: "s-ep",
  UserName: "alice",
  NowPlayingItem: {
    Id: "e1",
    Type: "Episode",
    Name: "Pilot",
    SeriesName: "Breaking Bad",
    SeriesId: "series1",
    ParentIndexNumber: 1,
    IndexNumber: 3,
    RunTimeTicks: ticks(47 * MIN),
  },
  PlayState: { PositionTicks: 0, IsPaused: false },
};

// ---------- toActivity ----------

test("filme: título com ano, sem state, progresso pelos timestamps", () => {
  const a = toActivity(movie, NOW, "https://image.tmdb.org/t/p/w500/duna.jpg");
  assert.deepEqual(a, {
    details: "Duna (2021)",
    state: undefined,
    largeImage: "https://image.tmdb.org/t/p/w500/duna.jpg",
    largeText: "Duna (2021)",
    smallImage: PLAY_IMAGE,
    smallText: "Reproduzindo",
    start: NOW - 30 * MIN,
    end: NOW - 30 * MIN + 155 * MIN,
  });
});

test("episódio: série em details, temporada/episódio e nome em state", () => {
  const a = toActivity(episode, NOW);
  assert.equal(a.details, "Breaking Bad");
  assert.equal(a.state, "T1 · E3 — Pilot");
  assert.equal(a.start, NOW);
  assert.equal(a.end, NOW + 47 * MIN);
});

test("sem capa usa a imagem padrão", () => {
  assert.equal(toActivity(movie, NOW).largeImage, DEFAULT_IMAGE);
});

test("episódio duplo e números ausentes", () => {
  const double = { ...episode, NowPlayingItem: { ...episode.NowPlayingItem!, IndexNumberEnd: 4 } };
  assert.equal(toActivity(double, NOW).state, "T1 · E3-4 — Pilot");

  const noNumbers = {
    ...episode,
    NowPlayingItem: { ...episode.NowPlayingItem!, ParentIndexNumber: null, IndexNumber: null },
  };
  assert.equal(toActivity(noNumbers, NOW).state, "Pilot");
});

test("pausado: ícone de pausa no canto, sem timestamps, textos iguais", () => {
  const pausedMovie = toActivity({ ...movie, PlayState: { PositionTicks: ticks(MIN), IsPaused: true } }, NOW);
  assert.equal(pausedMovie.smallImage, PAUSE_IMAGE);
  assert.equal(pausedMovie.smallText, "Pausado");
  assert.equal(pausedMovie.state, undefined);
  assert.equal(pausedMovie.start, undefined);
  assert.equal(pausedMovie.end, undefined);

  const pausedEp = toActivity({ ...episode, PlayState: { IsPaused: true } }, NOW);
  assert.equal(pausedEp.state, "T1 · E3 — Pilot");
  assert.equal(pausedEp.smallImage, PAUSE_IMAGE);
});

test("tocando: ícone de play no canto", () => {
  assert.equal(toActivity(movie, NOW).smallImage, PLAY_IMAGE);
  assert.equal(toActivity(episode, NOW).smallText, "Reproduzindo");
});

test("sem duração: só start", () => {
  const a = toActivity({ ...movie, NowPlayingItem: { ...movie.NowPlayingItem!, RunTimeTicks: null } }, NOW);
  assert.equal(a.start, NOW - 30 * MIN);
  assert.equal(a.end, undefined);
});

test("textos respeitam o limite de 2 a 128 caracteres do Discord", () => {
  const long = toActivity({ ...movie, NowPlayingItem: { ...movie.NowPlayingItem!, Name: "x".repeat(300) } }, NOW);
  assert.equal(long.details.length, 128);
  const short = toActivity({ ...movie, NowPlayingItem: { ...movie.NowPlayingItem!, Name: "9", ProductionYear: null } }, NOW);
  assert.equal(short.details.length, 2);
});

// ---------- pickSession ----------

test("ignora outros usuários, sessões ociosas e mídia que não é vídeo; nome sem diferenciar maiúsculas", () => {
  const other = { ...movie, Id: "s-other", UserName: "Visita" };
  const idle: Session = { Id: "s-idle", UserName: "alice" };
  const music: Session = { ...movie, Id: "s-music", NowPlayingItem: { Id: "a1", Type: "Audio", Name: "Song" } };
  assert.equal(pickSession([other, idle, music], "ALICE", new Map(), NOW), undefined);
  assert.equal(pickSession([other, idle, music, movie], "ALICE", new Map(), NOW), movie);
});

test("mostra a sessão que começou por último", () => {
  const starts = new Map<string, number>();
  assert.equal(pickSession([movie], "alice", starts, NOW), movie);
  // episódio começa depois, em outro aparelho
  assert.equal(pickSession([movie, episode], "alice", starts, NOW + 15_000), episode);
  // continua sendo o episódio nos ciclos seguintes, mesmo com o filme mais ativo
  const busyMovie = { ...movie, LastActivityDate: new Date(NOW + 60_000).toISOString() };
  assert.equal(pickSession([busyMovie, episode], "alice", starts, NOW + 30_000), episode);
});

test("trocar de item na mesma sessão conta como novo início", () => {
  const starts = new Map<string, number>();
  pickSession([movie, episode], "alice", starts, NOW);
  const nextMovie = { ...movie, NowPlayingItem: { ...movie.NowPlayingItem!, Id: "m2" } };
  assert.equal(pickSession([nextMovie, episode], "alice", starts, NOW + 15_000), nextMovie);
});

test("empate na partida é desfeito pelo LastActivityDate", () => {
  const older = { ...movie, LastActivityDate: "2026-12-16T19:00:00Z" };
  const newer = { ...episode, LastActivityDate: "2026-12-16T19:59:00Z" };
  assert.equal(pickSession([older, newer], "alice", new Map(), NOW), newer);
  assert.equal(pickSession([newer, older], "alice", new Map(), NOW), newer);
});

test("esquece sessões que pararam", () => {
  const starts = new Map<string, number>();
  pickSession([movie, episode], "alice", starts, NOW);
  pickSession([episode], "alice", starts, NOW + 15_000);
  assert.deepEqual([...starts.keys()], ["s-ep:e1"]);
});

// ---------- hasChanged ----------

const base: Activity = toActivity(movie, NOW);

test("mesma atividade no ciclo seguinte não muda", () => {
  // 15s depois, a posição andou 15s: start/end iguais
  const later = toActivity({ ...movie, PlayState: { PositionTicks: ticks(30 * MIN + 15_000) } }, NOW + 15_000);
  assert.equal(hasChanged(base, later), false);
});

test("atraso no relato de posição dentro da tolerância não muda", () => {
  const stale = toActivity(movie, NOW + 10_000); // posição não andou em 10s
  assert.equal(hasChanged(base, stale), false);
});

test("seek para frente ou para trás muda", () => {
  const fwd = toActivity({ ...movie, PlayState: { PositionTicks: ticks(40 * MIN) } }, NOW);
  const back = toActivity({ ...movie, PlayState: { PositionTicks: ticks(29 * MIN) } }, NOW);
  assert.equal(hasChanged(base, fwd), true);
  assert.equal(hasChanged(base, back), true);
});

test("pausar e retomar mudam", () => {
  const paused = toActivity({ ...movie, PlayState: { PositionTicks: ticks(30 * MIN), IsPaused: true } }, NOW);
  assert.equal(hasChanged(base, paused), true);
  assert.equal(hasChanged(paused, base), true);
  assert.equal(hasChanged(paused, { ...paused }), false);
});

test("outro título, capa ou episódio muda", () => {
  assert.equal(hasChanged(base, toActivity(episode, NOW)), true);
  assert.equal(hasChanged(base, { ...base, largeImage: "https://image.tmdb.org/x.jpg" }), true);
});

test("começar e parar de tocar mudam; nada tocando continua igual", () => {
  assert.equal(hasChanged(null, base), true);
  assert.equal(hasChanged(base, null), true);
  assert.equal(hasChanged(null, null), false);
});
