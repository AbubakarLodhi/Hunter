// Music for Hunter: play, pause and skip on Spotify (desktop app) or YouTube.
//
// Spotify: the Mac app is controlled with AppleScript. With free Spotify developer keys
//          (Client ID/Secret) Hunter finds the exact song and plays it; without them he
//          opens Spotify's search for that song.
// YouTube: with a free YouTube Data API key Hunter plays the video right inside the app;
//          without one he opens YouTube's search results.

import { execFile } from 'node:child_process';

const SPOTIFY = 'com.spotify.client';

const run = (cmd, args, timeout = 8000) => new Promise((resolve, reject) =>
  execFile(cmd, args, { timeout }, (err, stdout, stderr) => (err ? reject(new Error((stderr || err.message).trim())) : resolve(stdout.trim()))));

const osa = (script) => run('osascript', ['-e', script]);
const tellSpotify = (cmd) => osa(`tell application id "${SPOTIFY}" to ${cmd}`);

let spotifyApp = null;
async function hasSpotifyApp() {
  if (process.platform !== 'darwin') return false;
  if (spotifyApp === null) spotifyApp = await osa(`id of application id "${SPOTIFY}"`).then(() => true, () => false);
  return spotifyApp;
}

function friendlyOsaError(err) {
  if (/-1743|not authorized|Not authorised/i.test(err.message)) {
    return new Error('macOS blocked Hunter from controlling Spotify. Allow it in System Settings → Privacy & Security → Automation, then try again.');
  }
  return err;
}

// ---------- Spotify Web API (client credentials: search only, no login) ----------
let token = null;
async function spotifyToken(id, secret) {
  if (token && token.until > Date.now()) return token.value;
  const res = await fetch('https://accounts.spotify.com/api/token', {
    method: 'POST',
    headers: { Authorization: `Basic ${Buffer.from(`${id}:${secret}`).toString('base64')}`, 'Content-Type': 'application/x-www-form-urlencoded' },
    body: 'grant_type=client_credentials',
    signal: AbortSignal.timeout(10000),
  });
  if (!res.ok) throw new Error('Spotify keys rejected. Check the Client ID and Secret in Settings.');
  const j = await res.json();
  token = { value: j.access_token, until: Date.now() + (j.expires_in - 60) * 1000 };
  return token.value;
}

// Moods and genres ("lo-fi chill beats", "relaxing music") play a playlist; anything else a song.
const GENERIC = /\b(music|beats|songs|playlist|mix|vibes|lo-?fi|chill|relax(ing)?|focus|study|workout|sleep|instrumental|ambient|jazz|classical|piano|hits)\b/i;

async function spotifyFind(query, keys) {
  const t = await spotifyToken(keys.spotifyId, keys.spotifySecret);
  const search = async (type) => {
    const res = await fetch(`https://api.spotify.com/v1/search?${new URLSearchParams({ q: query, type, limit: '5' })}`, {
      headers: { Authorization: `Bearer ${t}` }, signal: AbortSignal.timeout(10000),
    });
    if (!res.ok) throw new Error(`Spotify search failed (${res.status}).`);
    return res.json();
  };
  if (GENERIC.test(query)) {
    const list = (await search('playlist')).playlists?.items?.filter(Boolean)?.[0];
    if (list) return { uri: list.uri, title: `${list.name} (playlist)` };
  }
  const track = (await search('track')).tracks?.items?.[0];
  if (!track) return null;
  return { uri: track.uri, title: `${track.name} — ${track.artists.map((a) => a.name).join(', ')}` };
}

// ---------- YouTube Data API ----------
async function youtubeFind(query, key) {
  const res = await fetch(`https://www.googleapis.com/youtube/v3/search?${new URLSearchParams({
    part: 'snippet', q: query, type: 'video', videoEmbeddable: 'true', maxResults: '1', key,
  })}`, { signal: AbortSignal.timeout(10000) });
  if (res.status === 400 || res.status === 403) throw new Error('YouTube key rejected or out of quota. Check it in Settings.');
  if (!res.ok) throw new Error(`YouTube search failed (${res.status}).`);
  const item = (await res.json()).items?.[0];
  if (!item) return null;
  const decode = (s) => s.replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'");
  return { videoId: item.id.videoId, title: decode(item.snippet.title), channel: decode(item.snippet.channelTitle) };
}

/**
 * Returns how the browser should present it:
 *  { platform, mode: 'app'|'embed'|'search'|'link', title, videoId?, url?, note? }
 */
export async function playMusic({ query, platform }, settings) {
  const q = String(query || '').trim().slice(0, 200);
  if (!q) throw new Error('What should I play, boss?');
  const keys = settings.keys || {};
  const where = platform === 'spotify' || platform === 'youtube' ? platform : (settings.musicDefault || 'youtube');

  if (where === 'spotify') {
    if (!(await hasSpotifyApp())) {
      return { platform: 'spotify', mode: 'link', title: q, url: `https://open.spotify.com/search/${encodeURIComponent(q)}` };
    }
    try {
      if (keys.spotifyId && keys.spotifySecret) {
        const track = await spotifyFind(q, keys);
        if (track && /^spotify:(track|playlist):[A-Za-z0-9]+$/.test(track.uri)) {
          await tellSpotify(`play track "${track.uri}"`);
          return { platform: 'spotify', mode: 'app', title: track.title };
        }
      }
      await run('open', [`spotify:search:${q}`]);
      return { platform: 'spotify', mode: 'search', title: q, note: 'Opened Spotify search. Add Spotify keys in Settings so I can press play myself.' };
    } catch (err) {
      throw friendlyOsaError(err);
    }
  }

  if (keys.youtube) {
    const video = await youtubeFind(q, keys.youtube);
    if (video) return { platform: 'youtube', mode: 'embed', title: video.title, channel: video.channel, videoId: video.videoId };
  }
  return { platform: 'youtube', mode: 'link', title: q, url: `https://www.youtube.com/results?search_query=${encodeURIComponent(q)}` };
}

const SPOTIFY_COMMANDS = {
  pause: 'pause', stop: 'pause', resume: 'play', play: 'play', next: 'next track', previous: 'previous track',
};

/** Spotify transport + volume. YouTube is controlled in the browser. */
export async function spotifyControl(command, value) {
  if (!(await hasSpotifyApp())) throw new Error('Spotify app not found.');
  try {
    if (command === 'louder' || command === 'quieter') {
      const v = Number(await tellSpotify('sound volume')) || 50;
      const next = Math.max(0, Math.min(100, v + (command === 'louder' ? 15 : -15)));
      await tellSpotify(`set sound volume to ${next}`);
      return { volume: next };
    }
    if (command === 'volume' && Number.isFinite(Number(value))) {
      await tellSpotify(`set sound volume to ${Math.max(0, Math.min(100, Math.round(Number(value))))}`);
      return { volume: Number(value) };
    }
    if (command === 'get-volume') return { volume: Number(await tellSpotify('sound volume')) };
    const cmd = SPOTIFY_COMMANDS[command];
    if (!cmd) throw new Error(`Unknown music command: ${command}`);
    await tellSpotify(cmd);
    let title = null;
    try { title = await tellSpotify('(name of current track) & " — " & (artist of current track)'); } catch { /* nothing playing */ }
    return { ok: true, title };
  } catch (err) {
    throw friendlyOsaError(err);
  }
}
