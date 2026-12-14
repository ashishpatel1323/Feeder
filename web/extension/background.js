// The static rule (rules.json) covers pages Feeder opens in its frame. A link clicked inside that
// page loads from the site itself, so this adds a rule for frames in Feeder's own tabs as well.
const RULE_BASE = 1000

chrome.runtime.onMessage.addListener((msg, sender) => {
  if (msg?.type !== 'feeder-tab' || sender.tab?.id == null) return
  const tabId = sender.tab.id
  const id = RULE_BASE + (tabId % 100000)
  chrome.declarativeNetRequest.updateSessionRules({
    removeRuleIds: [id],
    addRules: [
      {
        id,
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

chrome.tabs.onRemoved.addListener((tabId) => {
  chrome.declarativeNetRequest.updateSessionRules({ removeRuleIds: [RULE_BASE + (tabId % 100000)] })
})
