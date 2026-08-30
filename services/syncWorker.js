const cron = require('node-cron');
const pool = require('../db/pool');
const { decrypt, encrypt } = require('./crypto');
const { refreshAccessToken } = require('./spotifyAuth');
const { getOrCreatePlaylist, appendTracks } = require('./playlistManager');

// Always force a real refresh rather than trusting a possibly-stale
// access_token — lesson learned from the YouTube version, where trusting
// an unexpired-looking token caused silent failures. Spotify's rate
// limits are generous enough that refreshing every poll (every few
// minutes) is completely fine.
async function refreshTokenIfNeeded(user) {
  const refreshToken = decrypt(user.refresh_token);
  const tokens = await refreshAccessToken(refreshToken);

  await pool.query(
    'UPDATE users SET access_token = $1, token_expiry = $2 WHERE id = $3',
    [encrypt(tokens.access_token), new Date(Date.now() + tokens.expires_in * 1000), user.id]
  );

  // Spotify occasionally rotates the refresh_token — persist it if so.
  if (tokens.refresh_token) {
    await pool.query('UPDATE users SET refresh_token = $1 WHERE id = $2', [
      encrypt(tokens.refresh_token),
      user.id,
    ]);
  }

  return tokens.access_token;
}

async function syncUser(user) {
  const accessToken = await refreshTokenIfNeeded(user);

  const playlist = await getOrCreatePlaylist(accessToken, user.id, user.spotify_id);

  // Only fetch plays after the last one we've already recorded, to avoid
  // re-processing the same 50 tracks every cycle. Spotify's `after` param
  // is a Unix ms timestamp (cursor-based pagination).
  const lastPlayed = await pool.query(
    'SELECT MAX(played_at) as last FROM tracked_tracks WHERE user_id = $1',
    [user.id]
  );
  const afterMs = lastPlayed.rows[0].last
    ? new Date(lastPlayed.rows[0].last).getTime()
    : 0;

  const url = new URL('https://api.spotify.com/v1/me/player/recently-played');
  url.searchParams.set('limit', '50');
  if (afterMs) url.searchParams.set('after', String(afterMs));

  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok) {
    throw new Error(`Fetching recently played failed: ${res.status} ${await res.text()}`);
  }
  const data = await res.json();

  const newUris = [];

  for (const item of data.items || []) {
    const track = item.track;
    const playedAt = item.played_at; // ISO timestamp, when playback occurred

    const insertRes = await pool.query(
      `INSERT INTO tracked_tracks
        (user_id, spotify_track_id, spotify_uri, title, artist, album, thumbnail_url, played_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       ON CONFLICT (user_id, spotify_track_id, played_at) DO NOTHING
       RETURNING id`,
      [
        user.id,
        track.id,
        track.uri,
        track.name,
        track.artists.map((a) => a.name).join(', '),
        track.album?.name,
        track.album?.images?.[track.album.images.length - 1]?.url, // smallest thumbnail
        playedAt,
      ]
    );

    if (insertRes.rows.length) {
      newUris.push({ uri: track.uri, trackedId: insertRes.rows[0].id });
    }
  }

  if (newUris.length) {
    await appendTracks(accessToken, playlist.spotify_playlist_id, newUris.map((t) => t.uri));
    await pool.query(
      `UPDATE tracked_tracks SET added_to_playlist = TRUE WHERE id = ANY($1::uuid[])`,
      [newUris.map((t) => t.trackedId)]
    );
  }
}

async function runSyncForAllUsers() {
  const { rows: users } = await pool.query('SELECT * FROM users WHERE is_paused = FALSE');
  for (const user of users) {
    try {
      await syncUser(user);
    } catch (err) {
      console.error(`Sync failed for user ${user.id}:`, err.message);
    }
  }
}

function startWorker() {
  // Spotify's recently-played history only holds the last ~50 plays, so
  // polling every 2 minutes keeps us from ever missing a track between
  // syncs during active listening.
  cron.schedule('*/2 * * * *', () => {
    runSyncForAllUsers().catch((err) => console.error('Sync cycle error:', err));
  });
  console.log('Spotify sync worker scheduled (every 2 min).');
}

module.exports = { startWorker, runSyncForAllUsers, syncUser };
