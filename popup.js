const connectionStatus = document.getElementById("connectionStatus");
const lastEnrichment = document.getElementById("lastEnrichment");
const enrichedCount = document.getElementById("enrichedCount");
const queueSize = document.getElementById("queueSize");
const enrichBtn = document.getElementById("enrichBtn");
const saveBtn = document.getElementById("saveBtn");
const supabaseUrlInput = document.getElementById("supabaseUrl");
const supabaseAnonKeyInput = document.getElementById("supabaseAnonKey");
const enrichFunctionUrlInput = document.getElementById("enrichFunctionUrl");
const toast = document.getElementById("toast");

// Load saved settings
chrome.storage.local.get(["supabaseUrl", "supabaseAnonKey", "enrichFunctionUrl"], (data) => {
  supabaseUrlInput.value = data.supabaseUrl || "";
  supabaseAnonKeyInput.value = data.supabaseAnonKey || "";
  enrichFunctionUrlInput.value = data.enrichFunctionUrl || "";
});

// Load status
chrome.runtime.sendMessage({ action: "getStatus" }, (status) => {
  if (chrome.runtime.lastError) return;

  if (status.configured) {
    connectionStatus.textContent = "Connected";
    connectionStatus.classList.add("ok");
  } else {
    connectionStatus.textContent = "Not configured";
    connectionStatus.classList.add("missing");
  }

  enrichedCount.textContent = status.enrichedCount || 0;
  queueSize.textContent = status.queueSize || 0;

  if (status.lastEnrichmentTime) {
    lastEnrichment.textContent = new Date(status.lastEnrichmentTime).toLocaleTimeString();
  } else {
    lastEnrichment.textContent = "Never";
  }
});

enrichBtn.addEventListener("click", () => {
  enrichBtn.textContent = "Enriching...";
  enrichBtn.disabled = true;

  chrome.runtime.sendMessage({ action: "manualEnrich" }, () => {
    setTimeout(() => {
      enrichBtn.textContent = "Enrich Now";
      enrichBtn.disabled = false;
      chrome.runtime.sendMessage({ action: "getStatus" }, (status) => {
        if (chrome.runtime.lastError) return;
        enrichedCount.textContent = status.enrichedCount || 0;
        queueSize.textContent = status.queueSize || 0;
        if (status.lastEnrichmentTime) {
          lastEnrichment.textContent = new Date(status.lastEnrichmentTime).toLocaleTimeString();
        }
      });
    }, 5000);
  });
});

saveBtn.addEventListener("click", () => {
  const url = supabaseUrlInput.value.trim();
  const anonKey = supabaseAnonKeyInput.value.trim();
  const fnUrl = enrichFunctionUrlInput.value.trim();

  if (!url || !anonKey || !fnUrl) {
    showToast("All fields are required.", "error");
    return;
  }

  chrome.storage.local.set(
    { supabaseUrl: url, supabaseAnonKey: anonKey, enrichFunctionUrl: fnUrl },
    () => {
      showToast("Settings saved.", "success");
      connectionStatus.textContent = "Connected";
      connectionStatus.className = "status-value ok";
    }
  );
});

// Test single URL
const testBtn = document.getElementById("testBtn");
const testUrlInput = document.getElementById("testUrl");
const testToast = document.getElementById("testToast");

testBtn.addEventListener("click", () => {
  const url = testUrlInput.value.trim();

  if (!url || !url.includes("upwork.com/jobs/")) {
    showTestToast("Enter a valid Upwork job URL.", "error");
    return;
  }

  // Extract upwork ID from URL — the ~XXXX part
  const match = url.match(/(~[a-zA-Z0-9]+)/);
  if (!match) {
    showTestToast("Could not extract job ID from URL.", "error");
    return;
  }

  testBtn.textContent = "Testing...";
  testBtn.disabled = true;

  chrome.runtime.sendMessage(
    { action: "testEnrichUrl", upworkUrl: url, upworkId: match[1] },
    (response) => {
      testBtn.textContent = "Test Enrich";
      testBtn.disabled = false;

      if (chrome.runtime.lastError) {
        showTestToast("Extension error.", "error");
        return;
      }

      if (response && response.ok) {
        showTestToast("Enrichment submitted successfully.", "success");
      } else {
        showTestToast(response?.error || "Enrichment failed.", "error");
      }
    }
  );
});

function showTestToast(msg, type) {
  testToast.textContent = msg;
  testToast.className = `toast ${type}`;
  setTimeout(() => { testToast.className = "toast"; }, 4000);
}

function showToast(msg, type) {
  toast.textContent = msg;
  toast.className = `toast ${type}`;
  setTimeout(() => {
    toast.className = "toast";
  }, 3000);
}
