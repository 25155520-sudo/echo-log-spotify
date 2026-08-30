import os
import streamlit as st
import requests
from datetime import datetime

API_BASE = os.environ.get("ECHO_LOG_API_BASE", "http://localhost:3001/api/dev")

st.set_page_config(page_title="Echo Log — Spotify", page_icon="🎵", layout="wide")

st.title("🎵 Echo Log — Spotify")
st.caption("Your auto-synced Spotify listening history")

with st.sidebar:
    st.header("Account")
    email = st.text_input("Your Spotify account email", value=st.session_state.get("email", ""))
    st.session_state["email"] = email

    sync_clicked = st.button("🔄 Sync now", use_container_width=True, disabled=not email)
    refresh_clicked = st.button("↻ Refresh view", use_container_width=True, disabled=not email)

    st.divider()
    st.caption(
        "Sync pulls your Spotify **recently played** tracks (a real, "
        "official listening-history signal — unlike YouTube, no need "
        "to like anything first) and mirrors new ones into your "
        "Echo Log playlist."
    )


def fetch_tracks(user_email: str):
    try:
        resp = requests.get(f"{API_BASE}/tracks", params={"email": user_email}, timeout=15)
        if resp.status_code == 404:
            return None, "No account found for that email. Log in via /auth/spotify first."
        resp.raise_for_status()
        return resp.json(), None
    except requests.exceptions.ConnectionError:
        return None, "Can't reach the server — make sure the Node server is running."
    except Exception as e:
        return None, str(e)


def trigger_sync(user_email: str):
    try:
        resp = requests.get(f"{API_BASE}/sync-now", params={"email": user_email}, timeout=30)
        if resp.status_code != 200:
            return None, resp.json().get("error", f"Sync failed ({resp.status_code})")
        return resp.json(), None
    except requests.exceptions.ConnectionError:
        return None, "Can't reach the server — make sure the Node server is running."
    except Exception as e:
        return None, str(e)


if not email:
    st.info("Enter the email tied to your Spotify account, in the sidebar, to view your data.")
    st.stop()

if sync_clicked:
    with st.spinner("Syncing with Spotify…"):
        result, err = trigger_sync(email)
    if err:
        st.error(f"Sync failed: {err}")
    else:
        st.success(f"Synced — {result['trackCount']} track(s) tracked so far.")

data, err = fetch_tracks(email)

if err:
    st.error(err)
    st.stop()

playlist = data.get("playlist")
col1, col2 = st.columns([3, 1])
with col1:
    st.subheader(f"{data['trackCount']} track(s) tracked")
    if data.get("displayName"):
        st.caption(f"Signed in as {data['displayName']}")
with col2:
    if playlist:
        st.link_button("▶ Open playlist on Spotify", playlist["url"], use_container_width=True)
    else:
        st.caption("No playlist created yet — sync at least once.")

st.divider()

tracks = data.get("tracks", [])

if not tracks:
    st.warning(
        "No tracks yet. Play a song on Spotify with this account, then click "
        "**Sync now** in the sidebar (may take a minute after playback starts)."
    )
    st.stop()

for t in tracks:
    with st.container(border=True):
        c1, c2, c3 = st.columns([1, 5, 2])
        with c1:
            if t.get("thumbnail_url"):
                st.image(t["thumbnail_url"], width=90)
        with c2:
            st.markdown(f"**{t['title']}**")
            st.caption(f"{t.get('artist') or 'Unknown artist'} — {t.get('album') or ''}")
        with c3:
            played_at = t.get("played_at")
            if played_at:
                try:
                    dt = datetime.fromisoformat(played_at.replace("Z", "+00:00"))
                    st.caption(dt.strftime("%b %d, %Y — %I:%M %p"))
                except ValueError:
                    st.caption(played_at)
            if t.get("added_to_playlist"):
                st.caption("✅ In playlist")
            else:
                st.caption("⏳ Not yet mirrored")
