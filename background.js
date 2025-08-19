chrome.action.onClicked.addListener(async (tab) => {
  if (!tab?.id) return;
  
  const analyticsPattern = /^https:\/\/www\.tiktok\.com\/tiktokstudio\/analytics\/\d+/;
  const isAnalyticsPage = analyticsPattern.test(tab.url || "");
  
  if (!isAnalyticsPage) {
    chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: () => {
        alert("Buka halaman: https://www.tiktok.com/tiktokstudio/analytics/<aweme_id> then click the extension");
      }
    });
    return;
  }
  
  chrome.tabs.sendMessage(tab.id, { type: "RUN_TIKTOK_ANALYSIS" }).catch(()=>{});
});