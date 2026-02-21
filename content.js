// PlaylistZero - Content Script
// Intercepts network requests to extract Bearer token AND client-token

(function() {
  'use strict';
  
  console.log('[INIT] PlaylistZero extension loaded');
  
  let lastBearerToken = null;
  let lastClientToken = null;
  let lastSentTime = 0;
  const THROTTLE_MS = 5000; // Only send tokens once per 5 seconds max
  
  // Helper to send tokens to extension (with deduplication and throttling)
  function sendTokens(bearerToken, clientToken, source) {
    const now = Date.now();
    
    // Skip if both tokens are same and sent recently
    if (bearerToken === lastBearerToken && clientToken === lastClientToken && (now - lastSentTime) < THROTTLE_MS) {
      return;
    }
    
    // Only log if something actually changed
    if (bearerToken !== lastBearerToken) {
      console.log(`[TOKEN] Bearer: ${bearerToken.slice(0, 20)}...`);
    }
    if (clientToken && clientToken !== lastClientToken) {
      console.log(`[TOKEN] Client: ${clientToken.slice(0, 20)}...`);
    }
    
    lastBearerToken = bearerToken;
    lastClientToken = clientToken;
    lastSentTime = now;
    
    // Post message to window for the bridge script
    window.postMessage({
      type: 'PLAYLIST_ZERO_TOKEN',
      bearerToken: bearerToken,
      clientToken: clientToken,
      source: source
    }, '*');
  }
  
  // Extract tokens from headers
  function extractTokensFromHeaders(headers) {
    let bearerToken = null;
    let clientToken = null;
    
    if (!headers) return { bearerToken, clientToken };
    
    if (headers instanceof Headers) {
      const auth = headers.get('Authorization') || headers.get('authorization');
      if (auth && auth.startsWith('Bearer ')) {
        bearerToken = auth.split(' ')[1];
      }
      clientToken = headers.get('client-token');
    } else if (typeof headers === 'object') {
      if (Array.isArray(headers)) {
        for (const [key, value] of headers) {
          if (key.toLowerCase() === 'authorization' && value.startsWith('Bearer ')) {
            bearerToken = value.split(' ')[1];
          }
          if (key.toLowerCase() === 'client-token') {
            clientToken = value;
          }
        }
      } else {
        const auth = headers['Authorization'] || headers['authorization'];
        if (auth && auth.startsWith('Bearer ')) {
          bearerToken = auth.split(' ')[1];
        }
        clientToken = headers['client-token'] || headers['Client-Token'];
      }
    }
    
    return { bearerToken, clientToken };
  }
  
  // Intercept fetch
  const originalFetch = window.fetch;
  window.fetch = async function(...args) {
    const [input, init] = args;
    const url = typeof input === 'string' ? input : input?.url || '';
    
    // Check if this is a Spotify API request
    if (url.includes('spotify.com')) {
      const { bearerToken, clientToken } = extractTokensFromHeaders(init?.headers);
      if (bearerToken) {
        sendTokens(bearerToken, clientToken, 'fetch');
      }
    }
    
    return originalFetch.apply(this, args);
  };
  
  // Intercept XMLHttpRequest
  const originalXHROpen = XMLHttpRequest.prototype.open;
  const originalXHRSetRequestHeader = XMLHttpRequest.prototype.setRequestHeader;
  const originalXHRSend = XMLHttpRequest.prototype.send;
  
  XMLHttpRequest.prototype.open = function(method, url, ...rest) {
    this._playlistZeroUrl = url;
    this._playlistZeroHeaders = {};
    return originalXHROpen.apply(this, [method, url, ...rest]);
  };
  
  XMLHttpRequest.prototype.setRequestHeader = function(name, value) {
    if (this._playlistZeroHeaders) {
      this._playlistZeroHeaders[name.toLowerCase()] = value;
    }
    return originalXHRSetRequestHeader.apply(this, [name, value]);
  };
  
  XMLHttpRequest.prototype.send = function(...args) {
    if (this._playlistZeroUrl && this._playlistZeroUrl.includes('spotify.com')) {
      const headers = this._playlistZeroHeaders || {};
      const auth = headers['authorization'];
      const clientToken = headers['client-token'];
      
      if (auth && auth.startsWith('Bearer ')) {
        sendTokens(auth.split(' ')[1], clientToken, 'xhr');
      }
    }
    return originalXHRSend.apply(this, args);
  };
  
  console.log('[INIT] Network interception active - capturing Bearer + client-token');
})();
