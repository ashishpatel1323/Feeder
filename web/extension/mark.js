// Tells Feeder this helper is installed, so its "Web page" pane shows pages instead of asking for it
document.documentElement.dataset.feederFrames = '1'
// Pages opened inside the frame can link on to other sites: let those show too, in this tab only
chrome.runtime.sendMessage({ type: 'feeder-tab' }).catch(() => undefined)
