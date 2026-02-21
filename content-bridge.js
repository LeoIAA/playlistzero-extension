// PlaylistZero - Content Bridge Script
// Runs in isolated world, relays messages from page context to background

(function() {
  'use strict';
  
  console.log('[BRIDGE] PlaylistZero bridge loaded');
  
  // Listen for messages from the injected script (MAIN world)
  window.addEventListener('message', function(event) {
    if (event.source !== window) return;
    
    if (event.data && event.data.type === 'PLAYLIST_ZERO_TOKEN') {
      console.log('[BRIDGE] Relaying tokens to background');
      chrome.runtime.sendMessage({
        type: 'TOKEN',
        bearerToken: event.data.bearerToken,
        clientToken: event.data.clientToken
      }).catch(() => {
        // Extension context invalidated, ignore
      });
    }
  });
})();
