import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_IMAGE, PAUSE_IMAGE, PLAY_IMAGE, hasChanged, pickSession, toActivity, type Activity, type Session } from "../src/presence.ts";

const NOW = Date.parse("2026-12-16T20:00:00Z");
const MIN = 60_000;
const ticks = (ms: number) => ms * 10_000;

const movie: Session = {
  Id: "s-movie",
  UserName: "Alice",
  NowPlayingItem: { Id: "m1", Type: "Movie", Name: "Dune", ProductionYear: 2021, RunTimeTicks: ticks(155 * MIN) },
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

test("movie: title with year, no state, progress via timestamps", () => {
  const a = toActivity(movie, NOW, "https://image.tmdb.org/t/p/w500/dune.jpg");
  assert.deepEqual(a, {
    details: "Dune (2021)",
    state: undefined,
    largeImage: "https://image.tmdb.org/t/p/w500/dune.jpg",
    largeText: "Dune (2021)",
    smallImage: PLAY_IMAGE,
    smallText: "Playing",
    start: NOW - 30 * MIN,
    end: NOW - 30 * MIN + 155 * MIN,
  });
});

test("episode: series in details, season/episode and name in state", () => {
  const a = toActivity(episode, NOW);
  assert.equal(a.details, "Breaking Bad");
  assert.equal(a.state, "S1 · E3 — Pilot");
  assert.equal(a.start, NOW);
  assert.equal(a.end, NOW + 47 * MIN);
});

test("no cover uses the default image", () => {
  assert.equal(toActivity(movie, NOW).largeImage, DEFAULT_IMAGE);
});

test("double episode and missing numbers", () => {
  const double = { ...episode, NowPlayingItem: { ...episode.NowPlayingItem!, IndexNumberEnd: 4 } };
  assert.equal(toActivity(double, NOW).state, "S1 · E3-4 — Pilot");

  const noNumbers = {
    ...episode,
    NowPlayingItem: { ...episode.NowPlayingItem!, ParentIndexNumber: null, IndexNumber: null },
  };
  assert.equal(toActivity(noNumbers, NOW).state, "Pilot");
});

test("paused: pause icon in the corner, no timestamps, same texts", () => {
  const pausedMovie = toActivity({ ...movie, PlayState: { PositionTicks: ticks(MIN), IsPaused: true } }, NOW);
  assert.equal(pausedMovie.smallImage, PAUSE_IMAGE);
  assert.equal(pausedMovie.smallText, "Paused");
  assert.equal(pausedMovie.state, undefined);
  assert.equal(pausedMovie.start, undefined);
  assert.equal(pausedMovie.end, undefined);

  const pausedEp = toActivity({ ...episode, PlayState: { IsPaused: true } }, NOW);
  assert.equal(pausedEp.state, "S1 · E3 — Pilot");
  assert.equal(pausedEp.smallImage, PAUSE_IMAGE);
});

test("playing: play icon in the corner", () => {
  assert.equal(toActivity(movie, NOW).smallImage, PLAY_IMAGE);
  assert.equal(toActivity(episode, NOW).smallText, "Playing");
});

test("no runtime: start only", () => {
  const a = toActivity({ ...movie, NowPlayingItem: { ...movie.NowPlayingItem!, RunTimeTicks: null } }, NOW);
  assert.equal(a.start, NOW - 30 * MIN);
  assert.equal(a.end, undefined);
});

test("texts respect Discord's 2 to 128 character limit", () => {
  const long = toActivity({ ...movie, NowPlayingItem: { ...movie.NowPlayingItem!, Name: "x".repeat(300) } }, NOW);
  assert.equal(long.details.length, 128);
  const short = toActivity({ ...movie, NowPlayingItem: { ...movie.NowPlayingItem!, Name: "9", ProductionYear: null } }, NOW);
  assert.equal(short.details.length, 2);
});

// ---------- pickSession ----------

test("ignores other users, idle sessions and non-video media; user name is case-insensitive", () => {
  const other = { ...movie, Id: "s-other", UserName: "Guest" };
  const idle: Session = { Id: "s-idle", UserName: "alice" };
  const music: Session = { ...movie, Id: "s-music", NowPlayingItem: { Id: "a1", Type: "Audio", Name: "Song" } };
  assert.equal(pickSession([other, idle, music], "ALICE", new Map(), NOW), undefined);
  assert.equal(pickSession([other, idle, music, movie], "ALICE", new Map(), NOW), movie);
});

test("shows the session that started most recently", () => {
  const starts = new Map<string, number>();
  assert.equal(pickSession([movie], "alice", starts, NOW), movie);
  // the episode starts later, on another device
  assert.equal(pickSession([movie, episode], "alice", starts, NOW + 15_000), episode);
  // it stays the episode on later cycles, even with the movie more active
  const busyMovie = { ...movie, LastActivityDate: new Date(NOW + 60_000).toISOString() };
  assert.equal(pickSession([busyMovie, episode], "alice", starts, NOW + 30_000), episode);
});

test("changing item in the same session counts as a new start", () => {
  const starts = new Map<string, number>();
  pickSession([movie, episode], "alice", starts, NOW);
  const nextMovie = { ...movie, NowPlayingItem: { ...movie.NowPlayingItem!, Id: "m2" } };
  assert.equal(pickSession([nextMovie, episode], "alice", starts, NOW + 15_000), nextMovie);
});

test("a tie on startup is broken by LastActivityDate", () => {
  const older = { ...movie, LastActivityDate: "2026-12-16T19:00:00Z" };
  const newer = { ...episode, LastActivityDate: "2026-12-16T19:59:00Z" };
  assert.equal(pickSession([older, newer], "alice", new Map(), NOW), newer);
  assert.equal(pickSession([newer, older], "alice", new Map(), NOW), newer);
});

test("forgets sessions that stopped", () => {
  const starts = new Map<string, number>();
  pickSession([movie, episode], "alice", starts, NOW);
  pickSession([episode], "alice", starts, NOW + 15_000);
  assert.deepEqual([...starts.keys()], ["s-ep:e1"]);
});

// ---------- hasChanged ----------

const base: Activity = toActivity(movie, NOW);

test("same activity on the next cycle does not change", () => {
  // 15s later the position moved 15s: same start/end
  const later = toActivity({ ...movie, PlayState: { PositionTicks: ticks(30 * MIN + 15_000) } }, NOW + 15_000);
  assert.equal(hasChanged(base, later), false);
});

test("a late position report within the tolerance does not change", () => {
  const stale = toActivity(movie, NOW + 10_000); // position did not move in 10s
  assert.equal(hasChanged(base, stale), false);
});

test("seeking forward or backward changes", () => {
  const fwd = toActivity({ ...movie, PlayState: { PositionTicks: ticks(40 * MIN) } }, NOW);
  const back = toActivity({ ...movie, PlayState: { PositionTicks: ticks(29 * MIN) } }, NOW);
  assert.equal(hasChanged(base, fwd), true);
  assert.equal(hasChanged(base, back), true);
});

test("pausing and resuming change", () => {
  const paused = toActivity({ ...movie, PlayState: { PositionTicks: ticks(30 * MIN), IsPaused: true } }, NOW);
  assert.equal(hasChanged(base, paused), true);
  assert.equal(hasChanged(paused, base), true);
  assert.equal(hasChanged(paused, { ...paused }), false);
});

test("another title, cover or episode changes", () => {
  assert.equal(hasChanged(base, toActivity(episode, NOW)), true);
  assert.equal(hasChanged(base, { ...base, largeImage: "https://image.tmdb.org/x.jpg" }), true);
});

test("starting and stopping playback change; nothing playing stays the same", () => {
  assert.equal(hasChanged(null, base), true);
  assert.equal(hasChanged(base, null), true);
  assert.equal(hasChanged(null, null), false);
});
