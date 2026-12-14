// Sklubot extension — the keyboard shortcut (« ask about this screen »):
// capture the visible tab, keep the screenshot for the panel, open the panel.
// The panel (panel.js) does the rest: upload the capture, send the message.
chrome.commands.onCommand.addListener(async (command) => {
  if (command !== "ask-about-screen") return;
  try {
    const dataUrl = await chrome.tabs.captureVisibleTab(chrome.windows.WINDOW_ID_CURRENT, { format: "png" });
    await chrome.storage.session.set({ pendingScreenshot: { dataUrl, at: Date.now() } });
  } catch {
    // No capture (no active tab, permission refused): the panel still opens, without a screenshot.
  }
  try {
    await chrome.sidePanel.open({ windowId: chrome.windows.WINDOW_ID_CURRENT });
  } catch {
    try { await chrome.action.openPopup(); } catch { /* the user can open it from the toolbar */ }
  }
});
