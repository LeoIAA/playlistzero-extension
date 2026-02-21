// PlaylistZero - Background Service Worker
// STORAGE ONLY - stores both bearerToken and clientToken

console.log('[INIT] PlaylistZero background service started');

let lastBearerToken = null;
let lastClientToken = null;

// Load existing tokens on startup
chrome.storage.local.get(['bearerToken', 'clientToken'], (result) => {
  if (result.bearerToken) {
    lastBearerToken = result.bearerToken;
    console.log('[INIT] Loaded existing bearer token');
  }
  if (result.clientToken) {
    lastClientToken = result.clientToken;
    console.log('[INIT] Loaded existing client token');
  }
});

// Listen for messages
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  
  // Store new tokens
  if (message.type === 'TOKEN') {
    const { bearerToken, clientToken } = message;
    
    // Skip if both tokens are same
    if (bearerToken === lastBearerToken && clientToken === lastClientToken) {
      sendResponse({ success: true, duplicate: true });
      return true;
    }
    
    const updates = {};
    
    if (bearerToken && bearerToken !== lastBearerToken) {
      console.log(`[TOKEN] New bearer: ${bearerToken.slice(0, 20)}...`);
      lastBearerToken = bearerToken;
      updates.bearerToken = bearerToken;
    }
    
    if (clientToken && clientToken !== lastClientToken) {
      console.log(`[TOKEN] New client: ${clientToken.slice(0, 20)}...`);
      lastClientToken = clientToken;
      updates.clientToken = clientToken;
    }
    
    if (Object.keys(updates).length > 0) {
      updates.tokenTimestamp = Date.now();
      
      chrome.storage.local.set(updates, () => {
        console.log('[TOKEN] Stored in chrome.storage.local');
        
        // Notify popup if open
        chrome.runtime.sendMessage({ 
          type: 'TOKEN_UPDATED',
          bearerToken: lastBearerToken,
          clientToken: lastClientToken
        }).catch(() => {
          // Popup not open, ignore
        });
      });
    }
    
    sendResponse({ success: true });
    return true;
  }
  
  // Get tokens from storage
  if (message.type === 'GET_TOKEN') {
    chrome.storage.local.get(['bearerToken', 'clientToken', 'tokenTimestamp', 'username'], (result) => {
      sendResponse({
        bearerToken: result.bearerToken || null,
        clientToken: result.clientToken || null,
        timestamp: result.tokenTimestamp || null,
        username: result.username || null
      });
    });
    return true;
  }
  
  // Clear tokens
  if (message.type === 'CLEAR_TOKEN') {
    lastBearerToken = null;
    lastClientToken = null;
    chrome.storage.local.remove(['bearerToken', 'clientToken', 'tokenTimestamp', 'username'], () => {
      console.log('[TOKEN] Cleared from storage');
      sendResponse({ success: true });
    });
    return true;
  }
  
  // Store username
  if (message.type === 'STORE_USERNAME') {
    chrome.storage.local.set({ username: message.username }, () => {
      console.log(`[STORAGE] Username cached: ${message.username}`);
      sendResponse({ success: true });
    });
    return true;
  }
  
  return true;
});

// Handle extension install/update
chrome.runtime.onInstalled.addListener((details) => {
  console.log(`[INIT] Extension ${details.reason}: PlaylistZero`);
});
