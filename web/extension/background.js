// Highlights, comments and summaries on any web page, kept in Feeder's sync (built from
// web/src/extension/sync.ts by `npm run build:extension`)
importScripts('sync.js')

// The static rule (rules.json) covers pages Feeder opens in its frame. A link clicked inside that
// page loads from the site itself, so this adds a rule for frames in Feeder's own tabs as well,
// and takes it away as soon as the tab leaves Feeder, so other sites keep every protection.
const RULE_BASE = 1000
const FEEDER_ORIGINS = [/^http:\/\/localhost(:\d+)?\//, /^http:\/\/127\.0\.0\.1(:\d+)?\//, /^https:\/\/feeder-web-snowy\.vercel\.app\//]

const ruleId = (tabId) => RULE_BASE + (tabId % 100000)
const isFeeder = (url) => FEEDER_ORIGINS.some((re) => re.test(url || ''))
const removeRule = (tabId) => chrome.declarativeNetRequest.updateSessionRules({ removeRuleIds: [ruleId(tabId)] })

chrome.runtime.onMessage.addListener((msg, sender) => {
  if (msg?.type !== 'feeder-tab' || sender.tab?.id == null || sender.frameId !== 0 || !isFeeder(sender.url)) return
  const tabId = sender.tab.id
  chrome.declarativeNetRequest.updateSessionRules({
    removeRuleIds: [ruleId(tabId)],
    addRules: [
      {
        id: ruleId(tabId),
        priority: 1,
        action: {
          type: 'modifyHeaders',
          responseHeaders: [
            { header: 'x-frame-options', operation: 'remove' },
            { header: 'content-security-policy', operation: 'remove' },
          ],
        },
        condition: { tabIds: [tabId], resourceTypes: ['sub_frame'] },
      },
    ],
  })
})

// The tab went to another site: its frames get their headers back
chrome.webNavigation.onCommitted.addListener((details) => {
  if (details.frameId === 0 && !isFeeder(details.url)) removeRule(details.tabId)
})

chrome.tabs.onRemoved.addListener(removeRule)

// Read aloud, speed read and fast read (built from web/src/extension/speech)
importScripts('speech-bg.js')
