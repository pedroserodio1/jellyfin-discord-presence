# Jellyfin Discord Rich Presence

![Node.js 24+](https://img.shields.io/badge/node-%3E%3D24-339933?logo=nodedotjs&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?logo=typescript&logoColor=white)
![Jellyfin](https://img.shields.io/badge/Jellyfin-00A4DC?logo=jellyfin&logoColor=white)
![Discord](https://img.shields.io/badge/Discord_Rich_Presence-5865F2?logo=discord&logoColor=white)
![License: MIT](https://img.shields.io/badge/license-MIT-blue)

Shows what you are watching on Jellyfin (movies, series and anime) on your Discord profile, whether you watch on your PC or on your TV.

![Discord profile showing "Watching Jellyfin" with the series poster, episode, progress bar and play icon](docs/presence.png)

- Works with movies and episodes. Shows the title, season/episode and a progress bar, always as a **Watching** activity.
- A small icon in the corner of the poster shows play or pause. While paused, the progress bar is hidden. When playback stops, the presence is cleared.
- Discord is only updated when something changes: title, pause, seek or cover. The app sends at most one update every 15s.
- The cover is the TMDB poster (for series, the series poster). If there is no poster, a default image is used.
- If more than one of your sessions is playing, the one that started most recently is shown.
- If Discord or Jellyfin is closed, the app waits and reconnects by itself.

It is a small Node.js + TypeScript app that runs on Windows next to your Jellyfin server (in Docker or not). It polls `GET /Sessions` and talks to the Discord desktop app over local IPC: no bot, no user token, no Jellyfin plugin.

---

## External setup guide

You need three things: a **Discord application**, a **Jellyfin API key** and, if you want covers, a **TMDB token**. Everything goes into the `.env` file.

```powershell
Copy-Item .env.example .env
```

### 1. Discord application → `DISCORD_CLIENT_ID`

The application name is what shows up on your profile, so choose it carefully.

1. Open https://discord.com/developers/applications and sign in.
2. Click **New Application**, name it **Jellyfin**, accept the terms and click **Create**.
3. In **General Information**, copy the **Application ID** into `.env`:
   ```
   DISCORD_CLIENT_ID=123456789012345678
   ```
4. **Default image:** go to **Rich Presence → Art Assets** and click **Add Image(s)**.
   - Use a square image of at least 512×512 (the Jellyfin logo, for example).
   - Name it **`jellyfin`**, exactly like that, in lowercase. That is the name the app looks for.
   - Click **Save Changes**. Discord may take a few minutes to start showing the image.
5. **Play and pause icons:** on the same page, upload the two files from this project's [`assets/`](assets) folder with these names:
   - [`assets/play.png`](assets/play.png) named **`play`**;
   - [`assets/pause.png`](assets/pause.png) named **`pause`**.

   They show up small, in the bottom-right corner of the poster: play while playing, pause while paused.
6. In the **Discord desktop app**, open **User Settings → Activity Privacy** and turn on **Share your detected activities with others** (the exact wording may vary between versions). Without it, nobody sees the presence.

No bot, OAuth2 or "Client Secret" is needed.

### 2. Jellyfin API key → `JELLYFIN_API_KEY`, `JELLYFIN_URL`, `JELLYFIN_USER`

1. Open Jellyfin in the browser (for example http://localhost:8096) as an **administrator**.
2. Go to **Dashboard → Advanced → API Keys**.
3. Click **+**, name it **Discord Presence** and copy the generated key:
   ```
   JELLYFIN_API_KEY=0123456789abcdef0123456789abcdef
   ```
4. Set the server address. If Jellyfin runs in Docker on the same PC with port 8096 published, it is:
   ```
   JELLYFIN_URL=http://localhost:8096
   ```
5. In `JELLYFIN_USER`, put the **user name** you watch with. It is listed under **Dashboard → Users** and is case-insensitive. Only that user's sessions are shown.
   ```
   JELLYFIN_USER=alice
   ```

The key has administrator access to the server. It only lives in `.env`, which is in `.gitignore`. To revoke it, delete it on the same page.

### 3. TMDB token → `TMDB_TOKEN` (optional)

Without the token, the presence always uses the default `jellyfin` image.

1. Create an account at https://www.themoviedb.org/signup and confirm your email.
2. Open https://www.themoviedb.org/settings/api and request a **Developer** key. Say it is for personal use and fill in the form. Approval is immediate.
3. The page shows two credentials. Copy the **API Read Access Token**, the long one that starts with `eyJ`. It is **not** the short "API Key".
   ```
   TMDB_TOKEN=eyJhbGciOiJIUzI1NiJ9....
   ```

Covers depend on Jellyfin having TMDB ids on the items. The **TheMovieDb** metadata provider is enabled by default. If a title shows up without a cover, use **Identify** or **Refresh Metadata** on it in Jellyfin.

---

## Running

Requires **Node.js 24** or newer. TypeScript runs directly, with no build step. Check with `node --version`; if it is missing or older, install it and open a new terminal:

```powershell
winget install OpenJS.NodeJS.LTS
```

Then, in the project folder:

```powershell
npm install
```

`start-presence.cmd` also checks the Node version and tells you what to do if it is missing.

### In the background (the normal way)

Double-click the shortcuts in the project folder:

| Shortcut | What it does |
| --- | --- |
| `start-presence.cmd` | Starts with no window. If it is already running, it just shows the status and the last log lines. |
| `stop-presence.cmd` | Stops the app. Discord clears the presence by itself. |

The log is written to `logs\presence.log`. It only gets a new line when something changes:

```
2026-12-16 20:01:15 [jellyfin] connected
2026-12-16 20:01:15 [cover] ok
2026-12-16 20:01:15 [discord] connected
2026-12-16 20:01:15 [presence] Breaking Bad — S1 · E3 — Pilot — Playing
2026-12-16 20:09:45 [presence] Breaking Bad — S1 · E3 — Pilot — Paused
```

To follow the log live:

```powershell
Get-Content .\logs\presence.log -Tail 20 -Wait -Encoding UTF8
```

### Start with Windows

The command below creates the scheduled task **Jellyfin Discord Presence**, which starts the app with no window when you sign in to Windows. No administrator rights needed.

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\presence.ps1 install
```

To undo it:

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\presence.ps1 uninstall
```

The same script also accepts `start`, `stop` and `status`. `status` shows the PID, RAM, whether the task is installed and the last log lines.

If you change your Node version (with nvm, for example), run `install` again, because the task stores the path to `node.exe`.

### Resource usage

Measured on a desktop PC:
- **CPU:** practically zero. 0.6s of CPU time over 7 minutes, since the app only makes one local request every 15s.
- **RAM:** about **80 MB**. Almost all of it is Node itself: an empty script already uses ~56 MB, native TypeScript adds ~10 MB and the app ~13 MB.

### In the terminal (for debugging)

```powershell
npm start
```

Shows the same log on screen. When you quit with Ctrl+C, Discord clears the presence by itself. Do not run it together with the background version, or two instances will fight over the presence.

Tests and type checking:

```powershell
npm test
```

```powershell
npm run typecheck
```

## Troubleshooting

| Message | What to do |
| --- | --- |
| `Node.js 24 or newer is required` | Run `winget install OpenJS.NodeJS.LTS`, then open a new terminal. |
| `Missing X in .env` | Copy `.env.example` to `.env` and fill it in. |
| `Jellyfin rejected the API key (401)` | Check the key under Dashboard → API Keys. |
| `fetch failed` / timeout on Jellyfin | Is the server up? Open `JELLYFIN_URL` in the browser. |
| `Discord is not running` | Open the Discord desktop app. The app connects by itself. |
| `Invalid Client ID` | `DISCORD_CLIENT_ID` must be the **Application ID**, digits only. |
| Friends do not see the presence | Turn on activity sharing (step 1.6). |
| No play/pause icon in the corner | Upload `play` and `pause` from `assets/` (step 1.5). If you uploaded them while Discord was open, reload Discord with Ctrl+R: it caches the asset list. |
| Default image instead of the cover | Check `TMDB_TOKEN` (it must be the Read Access Token) and the item's metadata. |
| Default image is blank | The asset must be named `jellyfin`. Wait a few minutes after saving. |

## Project layout

| File | Role |
| --- | --- |
| `src/presence.ts` | Pure logic: picks the session, builds the activity and decides whether it changed (this is what the tests cover) |
| `src/jellyfin.ts` | `GET /Sessions` and the series TMDB id (`GET /Items?ids=`) |
| `src/tmdb.ts` | TMDB poster, cached |
| `src/discord.ts` | Discord local IPC client (named pipe `discord-ipc-N`) |
| `src/index.ts` | Reads `.env`, runs the 15s loop and handles reconnection |
| `scripts/presence.ps1` | Starts and stops in the background, shows status, installs or removes start with Windows |
| `start-presence.cmd`, `stop-presence.cmd` | Double-click shortcuts for the script above |

## License

[MIT](LICENSE).
