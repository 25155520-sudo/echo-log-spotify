const express = require('express');
const pool = require('../db/pool');
const { syncUser } = require('../services/syncWorker');

const router = express.Router();

// DEV: trigger a sync by email, no session cookie needed.
router.get('/dev/sync-now', async (req, res) => {
  const { email } = req.query;
  if (!email) return res.status(400).json({ error: 'Pass ?email=you@example.com' });

  const { rows } = await pool.query('SELECT * FROM users WHERE email = $1', [email]);
  if (!rows.length) return res.status(404).json({ error: 'No user with that email' });

  try {
    await syncUser(rows[0]);
    const tracks = await pool.query(
      'SELECT title, artist, played_at FROM tracked_tracks WHERE user_id = $1 ORDER BY played_at DESC',
      [rows[0].id]
    );
    res.json({ status: 'synced', trackCount: tracks.rows.length, tracks: tracks.rows });
  } catch (err) {
    console.error('Dev sync error:', err);
    res.status(500).json({ error: err.message });
  }
});

// DEV: read tracks + playlist by email, no session cookie needed.
router.get('/dev/tracks', async (req, res) => {
  const { email } = req.query;
  if (!email) return res.status(400).json({ error: 'Pass ?email=you@example.com' });

  const { rows: userRows } = await pool.query('SELECT * FROM users WHERE email = $1', [email]);
  if (!userRows.length) return res.status(404).json({ error: 'No user with that email' });
  const user = userRows[0];

  const tracks = await pool.query(
    `SELECT title, artist, album, thumbnail_url, played_at, added_to_playlist
     FROM tracked_tracks WHERE user_id = $1 ORDER BY played_at DESC`,
    [user.id]
  );

  const playlistRes = await pool.query('SELECT * FROM playlists WHERE user_id = $1', [user.id]);
  const playlist = playlistRes.rows[0]
    ? {
        ...playlistRes.rows[0],
        url: `https://open.spotify.com/playlist/${playlistRes.rows[0].spotify_playlist_id}`,
      }
    : null;

  res.json({
    email: user.email,
    displayName: user.display_name,
    trackCount: tracks.rows.length,
    tracks: tracks.rows,
    playlist,
  });
});

module.exports = router;
