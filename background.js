const ALARM_NAME = "enrich-poll";
const POLL_INTERVAL_MINUTES = 2;
const TAB_TIMEOUT_MS = 45000;

let queue = [];
let processing = false;

chrome.runtime.onInstalled.addListener(() => {
  chrome.alarms.create(ALARM_NAME, { periodInMinutes: POLL_INTERVAL_MINUTES });
});

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === ALARM_NAME) {
    fetchUnenrichedJobs();
  }
});

async function fetchUnenrichedJobs() {
  const { supabaseUrl, supabaseAnonKey } = await chrome.storage.local.get([
    "supabaseUrl",
    "supabaseAnonKey",
  ]);

  if (!supabaseUrl || !supabaseAnonKey) return;

  try {
    const url =
      `${supabaseUrl}/rest/v1/jobs?verdict=in.(PASS,REVIEW)&client_data=is.null&select=id,upwork_id,upwork_url`;

    const res = await fetch(url, {
      headers: {
        Authorization: `Bearer ${supabaseAnonKey}`,
        apikey: supabaseAnonKey,
      },
    });

    if (!res.ok) return;

    const jobs = await res.json();

    if (jobs.length === 0) return;

    // Add jobs not already in the queue
    const existingIds = new Set(queue.map((j) => j.upwork_id));
    for (const job of jobs) {
      if (!existingIds.has(job.upwork_id)) {
        queue.push(job);
      }
    }

    await chrome.storage.local.set({ queueSize: queue.length });
    processQueue();
  } catch (err) {
    console.error("[Enrichment] Failed to fetch unenriched jobs:", err);
  }
}

async function processQueue() {
  if (processing || queue.length === 0) return;
  processing = true;

  while (queue.length > 0) {
    const job = queue.shift();
    await chrome.storage.local.set({ queueSize: queue.length });

    try {
      await enrichJob(job);
    } catch (err) {
      console.error(`[Enrichment] Failed to enrich ${job.upwork_id}:`, err);
    }
  }

  processing = false;
}

function enrichJob(job) {
  return new Promise((resolve) => {
    let tabId = null;
    let settled = false;

    const timeout = setTimeout(() => {
      if (!settled) {
        settled = true;
        if (tabId) chrome.tabs.remove(tabId).catch(() => {});
        console.warn(`[Enrichment] Timeout for ${job.upwork_id}`);
        resolve();
      }
    }, TAB_TIMEOUT_MS);

    // Listen for the content script's message
    function onMessage(message, sender, sendResponse) {
      if (message.action !== "clientData" || !sender.tab || sender.tab.id !== tabId) return;

      chrome.runtime.onMessage.removeListener(onMessage);
      clearTimeout(timeout);

      if (!settled) {
        settled = true;
        submitEnrichment(job.upwork_id, message.clientData)
          .then(() => {
            chrome.tabs.remove(tabId).catch(() => {});
            resolve();
          })
          .catch((err) => {
            console.error(`[Enrichment] Submit failed for ${job.upwork_id}:`, err);
            chrome.tabs.remove(tabId).catch(() => {});
            resolve();
          });
      }
    }

    chrome.runtime.onMessage.addListener(onMessage);

    chrome.tabs.create({ url: job.upwork_url, active: false }, (tab) => {
      tabId = tab.id;
    });
  });
}

async function submitEnrichment(upworkId, clientData) {
  const { enrichFunctionUrl, supabaseAnonKey } = await chrome.storage.local.get([
    "enrichFunctionUrl",
    "supabaseAnonKey",
  ]);

  if (!enrichFunctionUrl || !supabaseAnonKey) return;

  const res = await fetch(enrichFunctionUrl, {
    method: "PATCH",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${supabaseAnonKey}`,
    },
    body: JSON.stringify({ upworkId, clientData }),
  });

  if (!res.ok) {
    const body = await res.text();
    throw new Error(`${res.status}: ${body}`);
  }

  // Update stats
  const { enrichedCount } = await chrome.storage.local.get("enrichedCount");
  await chrome.storage.local.set({
    enrichedCount: (enrichedCount || 0) + 1,
    lastEnrichmentTime: new Date().toISOString(),
  });
}

// Handle messages from popup
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.action === "manualEnrich") {
    fetchUnenrichedJobs().then(() => sendResponse({ ok: true }));
    return true;
  }

  if (message.action === "testEnrichUrl") {
    const job = { upwork_id: message.upworkId, upwork_url: message.upworkUrl };
    enrichJob(job)
      .then(() => sendResponse({ ok: true }))
      .catch((err) => sendResponse({ ok: false, error: err.message }));
    return true;
  }

  if (message.action === "getStatus") {
    chrome.storage.local.get(
      ["enrichFunctionUrl", "supabaseUrl", "supabaseAnonKey", "enrichedCount", "lastEnrichmentTime", "queueSize"],
      (data) => {
        sendResponse({
          configured: !!(data.enrichFunctionUrl && data.supabaseUrl && data.supabaseAnonKey),
          enrichedCount: data.enrichedCount || 0,
          lastEnrichmentTime: data.lastEnrichmentTime || null,
          queueSize: data.queueSize || 0,
        });
      }
    );
    return true;
  }
});
