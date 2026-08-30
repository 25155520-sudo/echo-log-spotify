CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE IF NOT EXISTS users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  spotify_id TEXT UNIQUE NOT NULL,
  display_name TEXT,
  email TEXT,
  access_token TEXT NOT NULL,
  refresh_token TEXT NOT NULL,
  token_expiry TIMESTAMPTZ NOT NULL,
  is_paused BOOLEAN DEFAULT FALSE,
  created_at TIMESTAMPTZ DEFAULT now()
);

CREATE TABLE IF NOT EXISTS playlists (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID REFERENCES users(id) ON DELETE CASCADE,
  spotify_playlist_id TEXT NOT NULL,
  name TEXT DEFAULT 'Echo Log — My Listening History',
  created_at TIMESTAMPTZ DEFAULT now()
);

CREATE TABLE IF NOT EXISTS tracked_tracks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID REFERENCES users(id) ON DELETE CASCADE,
  spotify_track_id TEXT NOT NULL,
  spotify_uri TEXT NOT NULL,
  title TEXT NOT NULL,
  artist TEXT,
  album TEXT,
  thumbnail_url TEXT,
  played_at TIMESTAMPTZ NOT NULL,
  added_to_playlist BOOLEAN DEFAULT FALSE,
  created_at TIMESTAMPTZ DEFAULT now(),
  UNIQUE(user_id, spotify_track_id, played_at)
);

CREATE INDEX IF NOT EXISTS idx_tracks_user_played
  ON tracked_tracks(user_id, played_at DESC);
