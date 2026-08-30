const express = require('express');
const pool = require('../db/pool');
const { encrypt } = require('../services/crypto');
const { getAuthUrl, exchangeCodeForTokens, getUserProfile } = require('../services/spotifyAuth');

const router = express.Router();

router.get('/spotify', (req, res) => {
  res.redirect(getAuthUrl());
});

router.get('/spotify/callback', async (req, res) => {
  try {
    const { code, error } = req.query;
    if (error) return res.status(400).send(`Spotify auth error: ${error}`);

    const tokens = await exchangeCodeForTokens(code);
    const profile = await getUserProfile(tokens.access_token);

    const existing = await pool.query('SELECT id FROM users WHERE spotify_id = $1', [profile.id]);

    if (existing.rows.length) {
      await pool.query(
        `UPDATE users SET access_token = $1, refresh_token = $2, token_expiry = $3,
           display_name = $4, email = $5
         WHERE spotify_id = $6`,
        [
          encrypt(tokens.access_token),
          encrypt(tokens.refresh_token),
          new Date(Date.now() + tokens.expires_in * 1000),
          profile.display_name,
          profile.email,
          profile.id,
        ]
      );
      req.session.userId = existing.rows[0].id;
    } else {
      const insertRes = await pool.query(
        `INSERT INTO users (spotify_id, display_name, email, access_token, refresh_token, token_expiry)
         VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
        [
          profile.id,
          profile.display_name,
          profile.email,
          encrypt(tokens.access_token),
          encrypt(tokens.refresh_token),
          new Date(Date.now() + tokens.expires_in * 1000),
        ]
      );
      req.session.userId = insertRes.rows[0].id;
    }

    res.send('Logged in! You can close this tab and check the dashboard.');
  } catch (err) {
    console.error('Spotify OAuth callback failed:', err);
    res.status(500).send('Authentication failed: ' + err.message);
  }
});

module.exports = router;
