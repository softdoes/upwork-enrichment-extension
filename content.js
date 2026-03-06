// Runs on https://www.upwork.com/jobs/*
// Waits for the client sidebar to render, scrapes client data, sends to background.

(async () => {
  console.log("[Enrichment] Content script loaded on:", window.location.href);

  // Wait for page to be reasonably loaded — race all sidebar selectors in parallel
  const sidebarSelectors = [
    '[data-testid="about-client-sidebar"]',
    '.client-sidebar',
    '[class*="about-client"]',
    '[data-cy="about-client"]',
  ];

  const sidebar = await waitForAnySelector(sidebarSelectors, 20000);

  if (sidebar) {
    console.log("[Enrichment] Found sidebar via selector");
  } else {
    console.log("[Enrichment] No sidebar selector matched, scraping full page");
  }

  const data = scrapeClientData(document);
  console.log("[Enrichment] Scraped data:", JSON.stringify(data, null, 2));

  // Always send — even partial data is useful
  chrome.runtime.sendMessage({ action: "clientData", clientData: data });
  console.log("[Enrichment] Sent clientData to background");
})();

function waitForAnySelector(selectors, timeoutMs) {
  return new Promise((resolve) => {
    // Check immediately
    for (const sel of selectors) {
      const el = document.querySelector(sel);
      if (el) return resolve(el);
    }

    const interval = setInterval(() => {
      for (const sel of selectors) {
        const el = document.querySelector(sel);
        if (el) {
          clearInterval(interval);
          clearTimeout(timer);
          return resolve(el);
        }
      }
    }, 500);

    const timer = setTimeout(() => {
      clearInterval(interval);
      resolve(null);
    }, timeoutMs);
  });
}

function scrapeClientData(doc) {
  try {
    const getText = (selectors) => {
      for (const sel of selectors) {
        const el = doc.querySelector(sel);
        if (el && el.textContent.trim()) return el.textContent.trim();
      }
      return "";
    };

    const getByLabel = (labelText) => {
      const labels = doc.querySelectorAll("li, div, span, dt, h5, h6, small");
      for (const label of labels) {
        if (label.textContent.trim().toLowerCase().includes(labelText.toLowerCase())) {
          const parent = label.closest("li") || label.closest("div");
          if (parent) {
            const valueEl =
              parent.querySelector("strong") ||
              parent.querySelector("span:last-child") ||
              parent.querySelector("div:last-child");
            if (valueEl && valueEl !== label) return valueEl.textContent.trim();
          }
          const next = label.nextElementSibling;
          if (next) return next.textContent.trim();
        }
      }
      return "";
    };

    // Total spent
    const totalSpent = getByLabel("total spent") || getByLabel("amount spent") || "";

    // Payment verified
    const pageText = doc.body.innerText.toLowerCase();
    const paymentVerified = pageText.includes("payment verified") || pageText.includes("payment method verified");

    // Hire rate
    const hireRate = getByLabel("hire rate") || "";

    // Open jobs
    const openJobsRaw = getByLabel("open jobs") || getByLabel("jobs posted") || "";
    const openJobsMatch = openJobsRaw.match(/(\d+)/);
    const openJobs = openJobsMatch ? parseInt(openJobsMatch[1], 10) : 0;

    // Location
    const location =
      getText(['[data-testid="client-location"]', '[itemprop="country-name"]']) ||
      getByLabel("location") ||
      "";

    // Member since
    const memberSince = getByLabel("member since") || "";

    // Review score
    const ratingEl =
      doc.querySelector('[data-testid="client-rating"] span') ||
      doc.querySelector('[class*="rating"] span');
    const reviewScore = ratingEl ? parseFloat(ratingEl.textContent) || 0 : 0;

    // Review count
    const reviewCountRaw = getByLabel("reviews") || getByLabel("review");
    const reviewCountMatch = reviewCountRaw.match(/(\d+)/);
    const reviewCount = reviewCountMatch ? parseInt(reviewCountMatch[1], 10) : 0;

    return {
      totalSpent,
      paymentVerified,
      hireRate,
      openJobs,
      location,
      memberSince,
      reviewScore,
      reviewCount,
    };
  } catch (err) {
    console.error("[Enrichment] Scrape error:", err);
    return {
      totalSpent: "",
      paymentVerified: false,
      hireRate: "",
      openJobs: 0,
      location: "",
      memberSince: "",
      reviewScore: 0,
      reviewCount: 0,
    };
  }
}
