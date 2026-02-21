// PlaylistZero - Popup Logic
// Uses internal Spotify GraphQL API via api-partner.spotify.com

class PlaylistZeroPopup {
  constructor() {
    this.api = null;
    this.bearerToken = null;
    this.clientToken = null;
    this.username = null;
    this.isExporting = false;
    this.totalTracks = 0;
    
    // DOM Elements
    this.states = {
      disconnected: document.getElementById('state-disconnected'),
      connected: document.getElementById('state-connected'),
      exporting: document.getElementById('state-exporting'),
      error: document.getElementById('state-error')
    };
    
    this.elements = {
      username: document.getElementById('username'),
      usernameExporting: document.getElementById('username-exporting'),
      progressDetail: document.getElementById('progress-detail'),
      progressTracks: document.getElementById('progress-tracks'),
      errorMessage: document.getElementById('error-message'),
      btnRefresh: document.getElementById('btn-refresh'),
      btnExport: document.getElementById('btn-export'),
      btnCancel: document.getElementById('btn-cancel'),
      btnRetry: document.getElementById('btn-retry')
    };
    
    this.bindEvents();
    this.init();
  }
  
  bindEvents() {
    this.elements.btnRefresh.addEventListener('click', () => this.checkStorageOnly());
    this.elements.btnExport.addEventListener('click', () => this.startExport());
    this.elements.btnCancel.addEventListener('click', () => this.cancelExport());
    this.elements.btnRetry.addEventListener('click', () => this.checkStorageOnly());
    
    // Listen for token updates from background
    chrome.runtime.onMessage.addListener((message) => {
      if (message.type === 'TOKEN_UPDATED') {
        console.log('[POPUP] Tokens updated');
        this.checkStorageOnly();
      }
    });
  }
  
  async init() {
    console.log('[INIT] Popup initialized');
    await this.checkStorageOnly();
  }
  
  showState(stateName) {
    Object.values(this.states).forEach(el => el.classList.add('hidden'));
    if (this.states[stateName]) {
      this.states[stateName].classList.remove('hidden');
    }
  }
  
  // Check storage only - ZERO API calls
  async checkStorageOnly() {
    try {
      const response = await chrome.runtime.sendMessage({ type: 'GET_TOKEN' });
      
      if (!response.bearerToken) {
        console.log('[POPUP] No bearer token in storage');
        this.showState('disconnected');
        return;
      }
      
      if (!response.clientToken) {
        console.log('[POPUP] No client token yet - waiting for API request');
        this.elements.username.textContent = 'Waiting for client token...';
        this.showState('connected');
        return;
      }
      
      this.bearerToken = response.bearerToken;
      this.clientToken = response.clientToken;
      this.api = new SpotifyAPI(this.bearerToken, this.clientToken);
      
      // Use cached username if available
      if (response.username) {
        this.username = response.username;
        this.elements.username.textContent = this.username;
        console.log(`[POPUP] Ready, cached user: ${this.username}`);
      } else {
        this.elements.username.textContent = 'Ready to export';
        console.log('[POPUP] Ready, no cached username');
      }
      
      this.showState('connected');
      
    } catch (error) {
      console.error('[POPUP] Error checking storage:', error);
      this.showState('disconnected');
    }
  }
  
  async startExport() {
    if (this.isExporting) return;
    
    if (!this.bearerToken || !this.clientToken) {
      this.showError('Missing tokens. Play something on Spotify first.');
      return;
    }
    
    this.isExporting = true;
    this.totalTracks = 0;
    this.showState('exporting');
    
    console.log('[EXPORT] Starting library export...');
    
    try {
      const allTracks = [];
      
      // Step 1: Get all playlists (this also extracts username)
      this.updateProgress('Fetching playlists...', 0);
      const { playlists, username } = await this.api.getAllPlaylists((progress) => {
        this.updateProgress(`Fetching playlists... (${progress.current} found)`, this.totalTracks);
      });
      
      if (username) {
        this.username = username;
        this.elements.usernameExporting.textContent = this.username;
        await chrome.runtime.sendMessage({ type: 'STORE_USERNAME', username: this.username });
        console.log(`[EXPORT] User: ${this.username}`);
      }
      
      console.log(`[EXPORT] Found ${playlists.length} playlists`);
      
      // Step 2: Get tracks from each playlist
      for (let i = 0; i < playlists.length; i++) {
        const playlist = playlists[i];
        this.updateProgress(`Playlist ${i + 1}/${playlists.length}: "${playlist.name}"`, this.totalTracks);
        
        const tracks = await this.api.getPlaylistTracks(playlist.uri, playlist.name, (progress) => {
          this.updateProgress(
            `Playlist ${i + 1}/${playlists.length}: "${playlist.name}" (${progress.current}/${progress.total})`,
            this.totalTracks + progress.current
          );
        });
        
        // Add source info to each track
        tracks.forEach(track => {
          allTracks.push({
            source: 'playlist',
            playlist_name: playlist.name,
            ...track
          });
        });
        
        this.totalTracks += tracks.length;
      }
      
      // Step 3: Get Liked Songs
      this.updateProgress('Fetching Liked Songs...', this.totalTracks);
      const likedSongs = await this.api.getLikedSongs((progress) => {
        this.updateProgress(
          `Fetching Liked Songs... (${progress.current}/${progress.total})`,
          this.totalTracks + progress.current
        );
      });
      
      likedSongs.forEach(track => {
        allTracks.push({
          source: 'liked',
          playlist_name: 'Liked Songs',
          ...track
        });
      });
      
      this.totalTracks += likedSongs.length;
      console.log(`[EXPORT] Liked Songs: ${likedSongs.length} tracks`);
      console.log(`[EXPORT] Total: ${this.totalTracks} tracks from ${playlists.length} playlists + Liked Songs`);
      
      // Step 4: Generate CSV
      this.updateProgress('Generating CSV...', this.totalTracks);
      const csv = this.generateCSV(allTracks);
      
      const csvSize = new Blob([csv]).size;
      console.log(`[EXPORT] CSV generated: ${Math.round(csvSize / 1024)}KB`);
      
      // Step 5: Download
      this.downloadCSV(csv);
      
      // Done
      this.isExporting = false;
      this.elements.username.textContent = this.username || 'Export complete';
      this.showState('connected');
      
    } catch (error) {
      this.isExporting = false;
      
      if (error.message === 'CANCELLED') {
        console.log('[EXPORT] Export cancelled by user');
        this.showState('connected');
        return;
      }
      
      if (error.message === 'TOKEN_EXPIRED') {
        console.log('[EXPORT] Token expired');
        await chrome.runtime.sendMessage({ type: 'CLEAR_TOKEN' });
        this.showState('disconnected');
        return;
      }
      
      if (error.message === 'RATE_LIMITED') {
        this.showError('Rate limited. Wait a minute and try again.');
        return;
      }
      
      console.error('[EXPORT] Export failed:', error);
      this.showError(`Export failed: ${error.message}`);
    }
  }
  
  cancelExport() {
    if (this.api) {
      this.api.cancel();
    }
    this.isExporting = false;
    console.log('[EXPORT] Cancelling...');
  }
  
  updateProgress(detail, trackCount) {
    this.elements.progressDetail.textContent = detail;
    this.elements.progressTracks.textContent = `Tracks: ${trackCount}`;
  }
  
  generateCSV(tracks) {
    const headers = [
      'source',
      'playlist_name',
      'track_name',
      'artists',
      'album',
      'spotify_id',
      'duration_ms',
      'added_at'
    ];
    
    const rows = tracks.map(track => {
      return [
        this.escapeCSV(track.source),
        this.escapeCSV(track.playlist_name),
        this.escapeCSV(track.name),
        this.escapeCSV(track.artists.join('; ')),
        this.escapeCSV(track.album),
        this.escapeCSV(track.id || ''),
        track.duration_ms || '',
        this.escapeCSV(track.added_at || '')
      ].join(',');
    });
    
    return [headers.join(','), ...rows].join('\n');
  }
  
  escapeCSV(value) {
    if (value === null || value === undefined) return '';
    const str = String(value);
    if (str.includes(',') || str.includes('"') || str.includes('\n')) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  }
  
  downloadCSV(csv) {
    const date = new Date().toISOString().split('T')[0];
    const filename = `spotify_library_${date}.csv`;
    
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    
    chrome.downloads.download({
      url: url,
      filename: filename,
      saveAs: true
    }, (downloadId) => {
      console.log(`[EXPORT] Download triggered: ${filename}`);
      URL.revokeObjectURL(url);
    });
  }
  
  showError(message) {
    this.elements.errorMessage.textContent = message;
    this.showState('error');
  }
}

// Initialize popup
document.addEventListener('DOMContentLoaded', () => {
  new PlaylistZeroPopup();
});
