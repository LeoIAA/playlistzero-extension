# PlaylistZero - Spotify Library Exporter

Export your entire Spotify library (playlists + Liked Songs) to CSV.

## Installation

1. Download and unzip the extension
2. Open Chrome and go to `chrome://extensions/`
3. Enable "Developer mode" (toggle in top right)
4. Click "Load unpacked"
5. Select the `spotify-extension` folder

## Usage

1. Open [Spotify Web Player](https://open.spotify.com)
2. Play any song (this triggers API requests)
3. Click the PlaylistZero extension icon
4. Once connected, click "Export Library"
5. Wait for export to complete
6. CSV file will download automatically

## CSV Format

The exported CSV contains:

| Field | Description |
|-------|-------------|
| source | "playlist" or "liked" |
| playlist_name | Name of playlist or "Liked Songs" |
| track_name | Song title |
| artists | Semicolon-separated artist names |
| album | Album name |
| spotify_id | Spotify track ID |
| duration_ms | Track length in milliseconds |
| added_at | ISO timestamp when added |

## Console Logging

All operations are logged to the browser console with prefixes:
- `[INIT]` - Extension initialization
- `[TOKEN]` - Token detection/extraction
- `[API]` - API calls and responses
- `[EXPORT]` - Export progress and completion
- `[ERROR]` - Error messages

## Troubleshooting

**Token not detected:**
- Refresh the Spotify page
- Play a song to trigger API requests
- Check console for `[TOKEN]` logs

**401 Error:**
- Token expired - refresh Spotify page and play a song

**429 Rate Limited:**
- Extension will auto-retry after the specified wait time

## Notes

- Read-only: This extension only reads your library, never modifies it
- No backend: All processing happens locally in your browser
- Token expires: You may need to refresh Spotify periodically
