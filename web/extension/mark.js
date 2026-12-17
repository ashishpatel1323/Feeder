// Tells Feeder this helper is installed, so its "Web page" pane shows pages instead of asking for it
document.documentElement.dataset.feederFrames = '1'
// Pages opened inside the frame can link on to other sites: let those show too, in this tab only
chrome.runtime.sendMessage({ type: 'feeder-tab' }).catch(() => undefined)

// Highlights made on other sites go to the same sync as this Feeder: when the helper isn't
// connected yet and this Feeder has sync on, it joins it (as one more device)
setTimeout(() => {
  try {
    const open = indexedDB.open('feeder-web')
    // Don't create Feeder's database when it isn't there yet
    open.onupgradeneeded = () => open.transaction.abort()
    open.onsuccess = () => {
      const db = open.result
      if (!db.objectStoreNames.contains('kv')) return db.close()
      const req = db.transaction('kv').objectStore('kv').get('sync2')
      req.onsuccess = () => {
        const s = req.result && req.result.value
        db.close()
        if (s && s.syncCode && s.secretKey) {
          chrome.runtime.sendMessage({ type: 'connect-from-feeder', syncCode: s.syncCode, secretKey: s.secretKey, server: location.origin }).catch(() => undefined)
        }
      }
    }
  } catch {
    // no IndexedDB here
  }
}, 3000)
