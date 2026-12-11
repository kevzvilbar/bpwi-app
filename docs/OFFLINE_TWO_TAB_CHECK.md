# Manual check: two tabs, one outbox

Run this against **staging** after any change to the offline queue. It needs a real backend, so it is not part of CI.

1. Sign in as an operator and open `/field` in two tabs of the same browser.
2. In DevTools, set **both** tabs to Offline.
3. In one tab, log two activities with one photo each.
4. Set both tabs back to Online at about the same time, then tap **Sync Now** in the second tab.
5. Expected:
   - Each activity appears exactly once in `/activities`.
   - The `activity-media` bucket holds exactly one new object per photo.
   - The tab that did not get the lock shows "Another tab or window is already syncing" if you tapped **Sync Now** while the first was working.
   - Both queues read empty after focusing each tab.
