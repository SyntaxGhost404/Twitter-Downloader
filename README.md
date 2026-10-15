# Snag

A personal media downloader for X. Paste a post or profile link and Snag shows it the way the
new X Android app does in dark mode, then lets you save every photo, video and GIF in the best
quality X has, copy it, share it, or bundle a whole profile’s media into one ZIP.

The look is taken from the app itself: colors and type scale were decoded from the
`HorizonThemeColors` / `HorizonTypography` theme in the X for Android 12.35.0-alpha.03 package
(`Xv12.35.0-alpha.03.apks`, kept in this repo via Git LFS), and the icon set and the Chirp
typeface are pulled out of that package when you install. See [docs/horizon-theme.md](docs/horizon-theme.md).

## What it does

**Posts** (`/user/status/123`)
- The post as X renders it: thread context above, quote posts, link and broadcast cards, polls,
  Community Notes, alt-text badges, reply threads with “Show more replies”.
- A media panel under the post: every item with its resolution and file size, quality chips for
  videos (up to 2160p when X has it), MP4 or converted GIF for GIFs.
- Save one item, or everything as a ZIP. Copy an image straight to the clipboard, copy direct
  file links, copy the post text with real URLs instead of t.co, or an embed-friendly link.
- A full-screen viewer with swipe, pinch / double-tap zoom, drag-down to close, a video player
  with speed control, and keyboard shortcuts (`←` `→` `D` `Esc`).

**Profiles** (`/user`)
- The redesigned profile: uncropped 3:1 header, avatar (rounded square for business and
  government accounts), bio with links, location, website, birthday, join date and counts.
- X’s new tabs: Posts, Replies, Reposts, Media, Highlights, and Likes on your own profile.
- Media grid with All / Photos / Videos filters and infinite scroll. Long-press or **Select** to
  pick items, or **Save media → Newest 20 / 50 / 100 / 250 as ZIP**.
- Header photo and avatar at full size, alone or as a ZIP.

**Everywhere**
- Accepts x.com, twitter.com, mobile and embed-fixer links (fxtwitter, vxtwitter, fixupx…),
  `/i/status/…` links, `@handles`, bare post ids and t.co / pic.x.com short links.
- Same paths as X: swap `x.com` for Snag’s address in any link and it opens here.
- Paste several post links at once to open them together and download everything in one ZIP.
- Account search, recently viewed, a download log, file-name templates
  (`{user}_{id}_{n}`, plus `{date}`, `{time}`, `{res}` …), video-quality preference.
- Display settings like the app: Lights out, Dim and Default backgrounds, the six accent colors,
  five text sizes.
- Installable as an app. On Android it shows up in X’s share sheet (Web Share Target), and
  “Share file…” saves photos and videos to the gallery on phones.

## Getting started

Requires Node.js 20 or newer. There are no npm dependencies.

```sh
git lfs pull     # fetches the X package the icons and fonts come from
npm install      # nothing to download; extracts icons + Chirp into public/generated/
npm start        # http://localhost:3000
```

Without the package (for example a checkout without Git LFS) Snag still runs: it falls back to a
bundled icon set and the system font. `npm run assets` rebuilds `public/generated/` any time.

### Your X session

Single posts and profile headers work in guest mode. Profile timelines, the media grid, replies,
likes and account search need the cookies of a logged-in x.com session. Any one of these works:

- **Settings → Your account** in the app: paste a cookie-editor JSON export, a
  `auth_token=…; ct0=…` header, or a Netscape `cookies.txt`. Snag checks it against X before saving.
- A `cookies.json` or `cookies.txt` file in the project root.
- Environment variables: `X_COOKIES` (any of the formats above) or `X_AUTH_TOKEN` + `X_CT0`.

Saved sessions live in `data/session.json`. `cookies.json`, `cookies.txt` and `data/` are
git-ignored on purpose; the cookies give full access to the account, so keep them out of commits.
When X rotates `ct0`, Snag picks up the new value automatically.

## Configuration

| Variable | Default | |
| --- | --- | --- |
| `PORT` / `HOST` | `3000` / `0.0.0.0` | Where the server listens |
| `ACCESS_PASSWORD` | – | Puts the whole site behind HTTP basic auth (user `ACCESS_USER`, default `snag`). Set this on any public host. |
| `ALLOW_SESSION_EDITS` | `1` | `0` stops the settings page from changing the stored session |
| `X_COOKIES`, `X_AUTH_TOKEN`, `X_CT0` | – | Session from the environment (takes priority over saved files) |
| `DATA_DIR` | `./data` | Saved session and the cached GraphQL query ids |
| `APK_PATH` | first `.apks`/`.apk` in the root | Package to take icons and fonts from |
| `FFMPEG_PATH` | `ffmpeg` | Enables “Download as GIF” when present |
| `X_USER_AGENT` | desktop Chrome | User agent for requests to X |
| `LOG_REQUESTS` | – | `1` logs every request |

### Hosting it somewhere

Any Node host works (Replit, a VPS, a Raspberry Pi). Set `ACCESS_PASSWORD` before exposing it, put
the session in `X_COOKIES` (Replit: Secrets) rather than a file, and install ffmpeg if you want
GIF conversion. Hosts that clone without Git LFS get the fallback icons and fonts.

## How it talks to X

Snag uses the same internal GraphQL endpoints as x.com, signed with your session, or with a guest
token for the few that allow it (single posts, profiles by handle). Query ids rotate every few
weeks; the server reads the current ones from the x.com web bundle on start-up and whenever X
answers 404, and caches them in `data/operations.json`. Responses are cached for a couple of
minutes and rate-limit headers are tracked (Settings → About shows what’s left).

Media is fetched through `/api/media`, which only talks to X’s CDNs, passes range requests through
for seeking and adds a proper file name. ZIPs are streamed, so large bundles never sit in memory.

Known limits:
- Searching posts needs X’s `x-client-transaction-id` signature, which Snag doesn’t generate;
  account search (typeahead) works.
- X sometimes firewalls lookups by numeric user id (`/i/user/123` links). Handles are unaffected.
- Live broadcasts and Spaces aren’t downloadable; their cards link to X.
- Other people’s likes are private on X, so the Likes tab only appears on your own profile.
- Open-source Chromium builds without H.264 can’t preview X videos inline; downloads still work.

## Development

```sh
npm run dev      # restarts on server changes
npm test         # node --test, no dependencies
```

```
src/
  server.js          HTTP server, routes, static files
  x/                 client (auth, guest tokens, query ids), normalizers, link parser
  media.js           CDN proxy, ZIP streaming, ffmpeg GIF conversion
  apk/               ZIP + Android binary XML readers, vector drawable → SVG, extraction
public/
  css/               tokens.css holds the Horizon palette and type scale
  js/                router, views, components (posts, viewer, player, sheets)
test/                unit tests
```

Snag is a personal project and isn’t affiliated with X Corp.
