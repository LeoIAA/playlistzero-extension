// PlaylistZero - Spotify Internal API Wrapper
// Uses internal GraphQL endpoints (api-partner.spotify.com) instead of public API

const API_URL = 'https://api-partner.spotify.com/pathfinder/v2/query';
const RATE_LIMIT_DELAY = 500; // 500ms between requests (internal API is more lenient)

// Persisted query hashes (from Spotify Web Player)
const QUERIES = {
  libraryV3: '9f4da031f81274d572cfedaf6fc57a737c84b43d572952200b2c36aaa8fec1c6',
  fetchLibraryTracks: '087278b20b743578a6262c2b0b4bcd20d879c503cc359a2285baf083ef944240',
  fetchPlaylistContents: '7982b11e21535cd2594badc40030b745671b61a1fa66766e569d45e6364f3422'
};

class SpotifyAPI {
  constructor(bearerToken, clientToken) {
    this.bearerToken = bearerToken;
    this.clientToken = clientToken;
    this.abortController = null;
  }
  
  setTokens(bearerToken, clientToken) {
    this.bearerToken = bearerToken;
    this.clientToken = clientToken;
  }
  
  cancel() {
    if (this.abortController) {
      this.abortController.abort();
      this.abortController = null;
      console.log('[API] Request cancelled');
    }
  }
  
  async query(operationName, variables, retryCount = 0) {
    const hash = QUERIES[operationName];
    if (!hash) {
      throw new Error(`Unknown operation: ${operationName}`);
    }
    
    console.log(`[API] ${operationName} (offset: ${variables.offset || 0})`);
    
    // Rate limit delay
    await new Promise(r => setTimeout(r, RATE_LIMIT_DELAY));
    
    this.abortController = new AbortController();
    
    const body = {
      variables,
      operationName,
      extensions: {
        persistedQuery: {
          version: 1,
          sha256Hash: hash
        }
      }
    };
    
    try {
      const response = await fetch(API_URL, {
        method: 'POST',
        headers: {
          'accept': 'application/json',
          'content-type': 'application/json;charset=UTF-8',
          'authorization': `Bearer ${this.bearerToken}`,
          'client-token': this.clientToken,
          'app-platform': 'WebPlayer',
          'spotify-app-version': '1.2.83.325.gfd5ac077',
          'origin': 'https://open.spotify.com'
        },
        body: JSON.stringify(body),
        signal: this.abortController.signal
      });
      
      console.log(`[API] ${operationName} → ${response.status}`);
      
      if (response.status === 401) {
        console.log('[ERROR] 401 Unauthorized - Token expired');
        throw new Error('TOKEN_EXPIRED');
      }
      
      if (response.status === 429) {
        if (retryCount >= 3) {
          throw new Error('RATE_LIMITED');
        }
        const wait = 5000 * (retryCount + 1);
        console.log(`[ERROR] 429 Rate limited, waiting ${wait}ms`);
        await new Promise(r => setTimeout(r, wait));
        return this.query(operationName, variables, retryCount + 1);
      }
      
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }
      
      const data = await response.json();
      
      if (data.errors) {
        console.error('[API] GraphQL errors:', data.errors);
        throw new Error(data.errors[0]?.message || 'GraphQL error');
      }
      
      return data;
      
    } catch (error) {
      if (error.name === 'AbortError') {
        throw new Error('CANCELLED');
      }
      throw error;
    }
  }
  
  // Get user's display name from library response
  extractUsername(libraryData) {
    // The username is embedded in madeFor attributes of some playlists
    const items = libraryData?.data?.me?.libraryV3?.items || [];
    for (const item of items) {
      const owner = item?.item?.data?.ownerV2?.data;
      if (owner?.id && owner?.id !== 'spotify') {
        return owner.name || owner.username || owner.id;
      }
    }
    return null;
  }
  
  // Get all playlists from library
  async getAllPlaylists(onProgress) {
    const playlists = [];
    let offset = 0;
    const limit = 50;
    let username = null;
    
    while (true) {
      const data = await this.query('libraryV3', {
        filters: [],
        order: null,
        textFilter: '',
        features: ['LIKED_SONGS', 'YOUR_EPISODES_V2', 'PRERELEASES', 'EVENTS'],
        limit,
        offset,
        flatten: false,
        expandedFolders: [],
        folderUri: null,
        includeFoldersWhenFlattening: true
      });
      
      const items = data?.data?.me?.libraryV3?.items || [];
      
      // Extract username from first batch
      if (!username) {
        username = this.extractUsername(data);
      }
      
      // Filter for playlists only (not albums, podcasts, etc.)
      for (const item of items) {
        const itemData = item?.item?.data;
        const typeName = item?.item?.__typename;
        
        if (typeName === 'PlaylistResponseWrapper' && itemData?.__typename === 'Playlist') {
          playlists.push({
            uri: itemData.uri,
            name: itemData.name,
            id: itemData.uri.split(':').pop()
          });
        }
        // Also catch the "Liked Songs" pseudo-playlist
        if (typeName === 'LibraryPseudoPlaylistResponseWrapper' && itemData?.uri === 'spotify:collection:tracks') {
          // We'll handle Liked Songs separately
        }
      }
      
      if (onProgress) {
        onProgress({ current: playlists.length, total: null });
      }
      
      // Check if we have more
      if (items.length < limit) {
        break;
      }
      
      offset += limit;
    }
    
    console.log(`[API] Found ${playlists.length} playlists`);
    return { playlists, username };
  }
  
  // Get tracks from a specific playlist
  async getPlaylistTracks(playlistUri, playlistName, onProgress) {
    const tracks = [];
    let offset = 0;
    const limit = 50; // Use 50 like fetchPlaylistContents
    
    while (true) {
      const data = await this.query('fetchPlaylistContents', {
        uri: playlistUri,
        offset,
        limit
      });
      
      const content = data?.data?.playlistV2?.content;
      const items = content?.items || [];
      const totalCount = content?.totalCount || 0;
      
      for (const item of items) {
        const trackData = item?.itemV2?.data;
        if (trackData && trackData.__typename === 'Track') {
          tracks.push({
            name: trackData.name || '',
            uri: trackData.uri,
            id: trackData.uri?.split(':').pop(),
            artists: trackData.artists?.items?.map(a => a.profile?.name).filter(Boolean) || [],
            album: trackData.albumOfTrack?.name || '',
            duration_ms: trackData.trackDuration?.totalMilliseconds || 0,
            added_at: item.addedAt?.isoString || ''
          });
        }
      }
      
      if (onProgress) {
        onProgress({ current: tracks.length, total: totalCount, playlistName });
      }
      
      if (items.length < limit || tracks.length >= totalCount) {
        break;
      }
      
      offset += limit;
    }
    
    console.log(`[API] Playlist "${playlistName}": ${tracks.length} tracks`);
    return tracks;
  }
  
  // Get Liked Songs
  async getLikedSongs(onProgress) {
    const tracks = [];
    let offset = 0;
    const limit = 25; // Spotify uses 25 for this endpoint
    
    while (true) {
      const data = await this.query('fetchLibraryTracks', {
        offset,
        limit
      });
      
      const library = data?.data?.me?.library?.tracks;
      const items = library?.items || [];
      const totalCount = library?.totalCount || 0;
      
      for (const item of items) {
        const track = item?.track?.data;
        if (track && track.__typename === 'Track') {
          tracks.push({
            name: track.name,
            uri: track._uri || item.track?._uri,
            id: (track._uri || item.track?._uri)?.split(':').pop(),
            artists: track.artists?.items?.map(a => a.profile?.name).filter(Boolean) || [],
            album: track.albumOfTrack?.name || '',
            duration_ms: track.duration?.totalMilliseconds || 0,
            added_at: item.addedAt?.isoString || ''
          });
        }
      }
      
      if (onProgress) {
        onProgress({ current: tracks.length, total: totalCount });
      }
      
      if (items.length < limit || tracks.length >= totalCount) {
        break;
      }
      
      offset += limit;
    }
    
    console.log(`[API] Liked Songs: ${tracks.length} tracks`);
    return tracks;
  }
}

window.SpotifyAPI = SpotifyAPI;
