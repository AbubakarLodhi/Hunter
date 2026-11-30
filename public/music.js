// Hunter's music: a small "now playing" bar under Hunter that drives Spotify (Mac app)
// or an embedded YouTube player. Also lowers the music while Hunter is talking.
import { esc, icon, api, toast } from './lib.js';

let current = null;          // { platform, mode, title, videoId? }
let ytFrame = null;
let ducked = null;           // Spotify volume before ducking
let paused = false;
let bar = null;

export function mountMusicBar(container) {
  bar = document.createElement('div');
  bar.className = 'music-bar';
  bar.hidden = true;
  container.prepend(bar);
}

function render() {
  if (!bar) return;
  if (!current) { bar.hidden = true; bar.innerHTML = ''; ytFrame = null; return; }
  const yt = current.platform === 'youtube';
  const canControl = current.mode === 'app' || current.mode === 'search' || current.mode === 'embed';
  bar.hidden = false;
  bar.innerHTML = `
    <div class="music-art ${current.platform}">${current.mode === 'embed' ? '' : icon('music')}</div>
    <div class="music-info">
      <b title="${esc(current.title)}">${esc(current.title)}</b>
      <small>${yt ? 'YouTube' : 'Spotify'}${current.mode === 'search' ? ' · pick it in Spotify' : current.mode === 'link' ? ' · opened in a new tab' : paused ? ' · paused' : ' · playing'}</small>
    </div>
    ${current.mode === 'link' ? `<a class="btn sm" href="${esc(current.url)}" target="_blank" rel="noopener">${icon('external')} Open</a>` : ''}
    ${canControl ? `
      ${yt ? '' : `<button class="icon-btn" data-m="previous" title="Previous">${icon('prev')}</button>`}
      <button class="icon-btn" data-m="${paused ? 'resume' : 'pause'}" title="${paused ? 'Play' : 'Pause'}">${icon(paused ? 'play' : 'pause')}</button>
      ${yt ? '' : `<button class="icon-btn" data-m="next" title="Next">${icon('next')}</button>`}` : ''}
    <button class="icon-btn" data-m="stop" title="Stop">${icon('x')}</button>`;

  if (current.mode === 'embed') {
    ytFrame = document.createElement('iframe');
    ytFrame.className = 'yt-frame';
    ytFrame.allow = 'autoplay; encrypted-media';
    ytFrame.title = current.title;
    ytFrame.src = `https://www.youtube.com/embed/${encodeURIComponent(current.videoId)}?autoplay=1&enablejsapi=1&playsinline=1&origin=${encodeURIComponent(location.origin)}`;
    bar.querySelector('.music-art').append(ytFrame);
  }
  bar.querySelectorAll('[data-m]').forEach((b) => b.addEventListener('click', () => control(b.dataset.m)));
}

function yt(func, args = []) {
  ytFrame?.contentWindow?.postMessage(JSON.stringify({ event: 'command', func, args }), '*');
}

/** Play a song. Returns a short line Hunter can say if something needs the user. */
export async function play(query, platform = '') {
  const res = await api('/api/music/play', { method: 'POST', body: { query, platform } });
  if (current?.platform === 'youtube' && res.platform !== 'youtube') stopYouTube();
  current = res;
  paused = false;
  if (res.mode === 'link') window.open(res.url, '_blank', 'noopener');
  render();
  if (res.note) toast(res.note);
  return res;
}

function stopYouTube() { yt('stopVideo'); ytFrame = null; }

export async function control(command) {
  if (!current) {
    // Nothing started from Hunter, but Spotify may be playing on its own: try it.
    if (['pause', 'resume', 'next', 'previous', 'stop', 'louder', 'quieter'].includes(command)) {
      return api('/api/music/spotify', { method: 'POST', body: { command } }).catch((e) => toast(e.message, 'error'));
    }
    return;
  }
  try {
    if (current.platform === 'youtube') {
      if (command === 'pause') { yt('pauseVideo'); paused = true; }
      else if (command === 'resume' || command === 'play') { yt('playVideo'); paused = false; }
      else if (command === 'louder') yt('setVolume', [100]);
      else if (command === 'quieter') yt('setVolume', [35]);
      else if (command === 'stop') { stopYouTube(); current = null; }
      else if (command === 'next' || command === 'previous') toast('For another YouTube song, just ask me to play it.');
    } else {
      const r = await api('/api/music/spotify', { method: 'POST', body: { command: command === 'stop' ? 'pause' : command } });
      if (command === 'pause') paused = true;
      if (command === 'resume') paused = false;
      if (command === 'stop') current = null;
      else if (r?.title && (command === 'next' || command === 'previous')) { current.title = r.title; current.mode = 'app'; }
    }
  } catch (e) {
    toast(e.message, 'error');
  }
  render();
}

export const isPlaying = () => Boolean(current) && !paused && current.mode !== 'link';

/** Lower the music while Hunter talks, then bring it back. */
export async function duck(on) {
  if (!isPlaying()) return;
  if (current.platform === 'youtube') { yt('setVolume', [on ? 18 : 100]); return; }
  try {
    if (on && ducked == null) {
      const { volume } = await api('/api/music/spotify', { method: 'POST', body: { command: 'get-volume' } });
      ducked = volume;
      await api('/api/music/spotify', { method: 'POST', body: { command: 'volume', value: Math.round(volume * 0.3) } });
    } else if (!on && ducked != null) {
      const v = ducked;
      ducked = null;
      await api('/api/music/spotify', { method: 'POST', body: { command: 'volume', value: v } });
    }
  } catch { /* music control is best-effort */ }
}
