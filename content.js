// =============================================
// AUTO-PILOT: Handle page load events
// =============================================
const FORM_URLS = {
  "ECCE_Teacher": "1FAIpQLSejjEEKwPdT-PTmnqsHvyGsFjhpCU9Y-gwqFkPPjm9srt1rDg",
  "Head_Teacher":  "1FAIpQLSc3wk0pB1pBqvOxm3l_6Qi53WgoPIv-fpYjwszqqXJF_G3SIw",
  "Caregiver":     "1FAIpQLSd-uZSR9CS7eX5tn0agJpchMC4Z0ieLdQ5mijo984jS9ItU3g"
};

function detectFormType(url) {
  for (let [type, id] of Object.entries(FORM_URLS)) {
    if (url.includes(id)) return type;
  }
  // Fallback: text-based
  const text = document.body.innerText.toLowerCase();
  if (text.includes("name of ecce teacher")) return "ECCE_Teacher";
  if (text.includes("name of caregiver")) return "Caregiver";
  if (text.includes("name of head teacher")) return "Head_Teacher";
  return "Unknown";
}

function clickSubmit() {
  const buttons = document.querySelectorAll('div[role="button"]');
  for (let btn of buttons) {
    const btnText = btn.innerText.toLowerCase();
    if (btnText.includes('submit') || btnText.includes('جمع') || btnText.includes('موکل')) {
      btn.click();
      return true;
    }
  }
  return false;
}

// Get the name value from a record object
function getNameFromRecord(record) {
  for (let key in record) {
    if (key.toLowerCase().includes("name") && 
        !key.toLowerCase().includes("timestamp") &&
        key !== "id") {
      return String(record[key] || "").toLowerCase().trim().replace(/\s+/g, ' ');
    }
  }
  return null;
}

// Check if a record's name already exists in the Google Sheet
async function isAlreadySubmittedInSheet(formType, record) {
  return new Promise((resolve) => {
    const name = getNameFromRecord(record);
    if (!name) { resolve(false); return; }

    chrome.runtime.sendMessage(
      { action: "check_sheet", formType: formType },
      (response) => {
        if (chrome.runtime.lastError || !response || !response.success || !response.names) {
          // Can't reach sheet — don't block, allow submission
          resolve(false);
          return;
        }
        // Check if this name exists in sheet (case-insensitive)
        const found = response.names.some(n => n === name || n.includes(name) || name.includes(n));
        resolve(found);
      }
    );
  });
}

(async function initPage() {
  const url = window.location.href;

  // Function to handle the success page (whether loaded directly or via AJAX)
  async function handleFormResponse() {
    const result = await chrome.storage.local.get(['autoPilotCurrentId', 'autoPilotFormType', 'autoPilot']);
    
    // Mark current record as submitted (per-form key)
    if (result.autoPilotCurrentId !== undefined && result.autoPilotCurrentId !== null && result.autoPilotFormType) {
      const storageKey = `submitted_${result.autoPilotFormType}`;
      const stored = await chrome.storage.local.get([storageKey]);
      const submittedIds = stored[storageKey] || [];
      if (!submittedIds.includes(result.autoPilotCurrentId)) {
        submittedIds.push(result.autoPilotCurrentId);
        const saveObj = {};
        saveObj[storageKey] = submittedIds;
        saveObj['autoPilotCurrentId'] = null;
        await chrome.storage.local.set(saveObj);
      }
    }

    // Redirect back to form
    const links = document.querySelectorAll('a');
    for (let link of links) {
      const text = link.innerText.toLowerCase();
      if (text.includes("submit another response") || text.includes("مزید جواب") || link.href.includes("viewform")) {
        window.location.href = link.href;
        return true;
      }
    }
    return false;
  }

  // Continuously check for "Submit another response" in case of AJAX submit
  setInterval(async () => {
    if (window.location.href.includes("formResponse") || document.body.innerText.toLowerCase().includes("submit another response") || document.body.innerText.toLowerCase().includes("مزید جواب")) {
      const handled = await handleFormResponse();
      if (handled) return; // Wait for redirect
    }
  }, 2000);

  // If already on formResponse page on initial load
  if (url.includes("formResponse")) {
    await handleFormResponse();
    return;
  }

  // ---- viewform page: auto-pilot fill ----
  const result = await chrome.storage.local.get(['autoPilot', 'autoPilotFormType']);
  if (!result.autoPilot) return;

  const formType = detectFormType(url);
  if (formType === "Unknown") return;

  // Get per-form submitted IDs
  const storageKey = `submitted_${formType}`;
  const stored = await chrome.storage.local.get([storageKey]);
  const submittedIds = stored[storageKey] || [];

  // Fetch pending records
  const dataUrl = chrome.runtime.getURL(`${formType}/data.json`);
  let data;
  try {
    const resp = await fetch(dataUrl);
    data = await resp.json();
  } catch(e) {
    await chrome.storage.local.set({ autoPilot: false });
    return;
  }

  const pending = data.filter(r => !submittedIds.includes(r.id));

  if (pending.length === 0) {
    // All done!
    await chrome.storage.local.set({ autoPilot: false });
    const banner = document.createElement('div');
    banner.style.cssText = 'position:fixed;top:0;left:0;width:100%;background:#4caf50;color:white;text-align:center;padding:15px;font-size:18px;font-weight:bold;z-index:99999;';
    banner.textContent = `✅ Auto-Pilot Complete! All ${formType.replace(/_/g,' ')} records submitted.`;
    document.body.prepend(banner);
    return;
  }

  // ---- Find next record that is NOT already in the Google Sheet ----
  let nextRecord = null;
  const sheetSkippedIds = [];

  // Show checking banner
  const checkBanner = document.createElement('div');
  checkBanner.style.cssText = 'position:fixed;top:0;left:0;width:100%;background:#ff9800;color:white;text-align:center;padding:10px;font-size:14px;font-weight:bold;z-index:99999;';
  checkBanner.textContent = `🔍 Checking Google Sheet for duplicates... (${pending.length} pending)`;
  document.body.prepend(checkBanner);

  for (let candidate of pending) {
    const alreadyInSheet = await isAlreadySubmittedInSheet(formType, candidate);
    if (alreadyInSheet) {
      // Mark as submitted in local storage too & skip
      sheetSkippedIds.push(candidate.id);
    } else {
      nextRecord = candidate;
      break;
    }
  }

  // Batch-mark the sheet-skipped ones in storage
  if (sheetSkippedIds.length > 0) {
    const updatedIds = [...submittedIds, ...sheetSkippedIds];
    const saveObj = {};
    saveObj[storageKey] = updatedIds;
    await chrome.storage.local.set(saveObj);
  }

  checkBanner.remove();

  if (!nextRecord) {
    // All done!
    await chrome.storage.local.set({ autoPilot: false });
    const banner = document.createElement('div');
    banner.style.cssText = 'position:fixed;top:0;left:0;width:100%;background:#4caf50;color:white;text-align:center;padding:15px;font-size:18px;font-weight:bold;z-index:99999;';
    banner.textContent = `✅ Auto-Pilot Complete! All ${formType.replace(/_/g,' ')} records submitted.`;
    document.body.prepend(banner);
    return;
  }

  // Save which record we are filling now (for formResponse to mark it)
  await chrome.storage.local.set({ autoPilotCurrentId: nextRecord.id, autoPilotFormType: formType });

  // Show fill banner
  const banner = document.createElement('div');
  banner.style.cssText = 'position:fixed;top:0;left:0;width:100%;background:#1a73e8;color:white;text-align:center;padding:10px;font-size:14px;font-weight:bold;z-index:99999;';
  const remaining = pending.length - sheetSkippedIds.length;
  banner.textContent = `🤖 Auto-Pilot: Filling ID ${nextRecord.id} | ${submittedIds.length + sheetSkippedIds.length} done, ${remaining} remaining...`;
  document.body.prepend(banner);

  // Wait for form to fully render then fill
  setTimeout(() => {
    fillGoogleForm(nextRecord);
    // Submit after fill
    setTimeout(() => {
      const clicked = clickSubmit();
      if (!clicked) {
        setTimeout(clickSubmit, 1000);
      }
    }, 2000);
  }, 3000);

})();

// =============================================
// MANUAL MODE: Message listener from popup
// =============================================
chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (request.action === "detect_form") {
    const formType = detectFormType(window.location.href);
    sendResponse({ formType: formType, url: window.location.href });

  } else if (request.action === "fill_form") {
    fillGoogleForm(request.data);
    setTimeout(() => {
      clickSubmit();
      setTimeout(() => {
        const errorMsg = document.querySelector('div[role="alert"]');
        const errorText = document.body.innerText.toLowerCase();
        if (errorMsg || errorText.includes("this is a required question")) {
          sendResponse({ status: "error", message: "Required fields missing." });
        } else {
          sendResponse({ status: "success" });
        }
      }, 1000);
    }, 1000);
  }
  return true;
});

// =============================================
// FORM FILL LOGIC
// =============================================
function normalizeText(text) {
  if (!text) return "";
  return text.toLowerCase().replace(/[^a-z0-9]/g, '');
}

function triggerClick(element) {
  element.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, view: window }));
  element.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true, view: window }));
  element.click();
}

function fillGoogleForm(data) {
  const dataMap = {};
  for (let key in data) {
    if (key === 'id' || key === 'Timestamp' || key === 'Score') continue;
    let normKey = normalizeText(key);
    normKey = normKey.replace(/^\d+/, '');
    if (normKey.length >= 3) {
      dataMap[normKey] = data[key];
    }
  }

  const questionDivs = document.querySelectorAll('div[jsmodel="CP1oW"]');
  
  questionDivs.forEach(div => {
    const titleEl = div.querySelector('div[role="heading"]');
    if (!titleEl) return;
    
    let title = normalizeText(titleEl.innerText);
    title = title.replace(/^\d+/, '');
    
    let bestMatchValue = null;
    
    if (dataMap[title]) {
      bestMatchValue = dataMap[title];
    } else {
      const sortedKeys = Object.keys(dataMap).sort((a, b) => b.length - a.length);
      for (let key of sortedKeys) {
        if (title.includes(key)) {
          if (key.length <= 4 && title.length > key.length + 4) continue;
          if (key.includes('qualification') && title.includes('teacher')) continue;
          bestMatchValue = dataMap[key];
          break;
        }
      }
      if (!bestMatchValue && title.length > 4) {
        const sortedKeys2 = Object.keys(dataMap).sort((a, b) => b.length - a.length);
        for (let key of sortedKeys2) {
          if (key.includes(title)) {
            bestMatchValue = dataMap[key];
            break;
          }
        }
      }
    }
    
    if (!bestMatchValue) {
      if (title.includes("medium") || title.includes("instruction")) {
        bestMatchValue = getPartialMatchValue(dataMap, "medium");
      } else if (title.includes("qualification") && !title.includes("professional") && !title.includes("teacher")) {
        bestMatchValue = getPartialMatchValue(dataMap, "qualification");
      } else if (title.includes("gender")) {
        bestMatchValue = getPartialMatchValue(dataMap, "gender");
      } else if (title === "age" || title === "3age" || (title.includes("age") && !title.includes("encourage") && !title.includes("average") && !title.includes("language"))) {
        bestMatchValue = getPartialMatchValue(dataMap, "age");
      }
    }

    if (!bestMatchValue) return;

    const textInput = div.querySelector('input[type="text"]');
    const textArea = div.querySelector('textarea');
    
    if (textInput) {
      textInput.focus();
      textInput.value = bestMatchValue;
      textInput.dispatchEvent(new Event('input', { bubbles: true }));
      textInput.dispatchEvent(new Event('change', { bubbles: true }));
    } else if (textArea) {
      textArea.focus();
      textArea.value = bestMatchValue;
      textArea.dispatchEvent(new Event('input', { bubbles: true }));
      textArea.dispatchEvent(new Event('change', { bubbles: true }));
    } else {
      const options = div.querySelectorAll('div[role="radio"], div[role="checkbox"], span[dir="auto"], label');
      const valLower = normalizeText(String(bestMatchValue));
      
      const isValidMatch = (optText, valText) => {
        if (optText === valText) return true;
        if ((valText === "male" && optText === "female") || (optText === "male" && valText === "female")) return false;
        if (optText.length < 3 || valText.length < 3) return false;
        return optText.includes(valText) || valText.includes(optText);
      };

      let targetOption = null;

      options.forEach(opt => {
        if (targetOption) return;
        const optVal = opt.getAttribute('data-value') || opt.getAttribute('data-answer-value');
        if (optVal) {
          const optLower = optVal.toLowerCase().replace(/[^a-z0-9]/g, '');
          if (isValidMatch(optLower, valLower)) targetOption = opt;
        }
      });
      
      if (!targetOption) {
        options.forEach(opt => {
          if (targetOption) return;
          const textEl = opt.innerText;
          if (textEl) {
            const optLower = textEl.toLowerCase().replace(/[^a-z0-9]/g, '');
            if (isValidMatch(optLower, valLower)) targetOption = opt;
          }
        });
      }

      const allTogglables = div.querySelectorAll('div[role="radio"], div[role="checkbox"]');
      allTogglables.forEach(togg => {
        let isTarget = false;
        if (targetOption) {
          const toggLabel = togg.closest('label');
          const targetLabel = targetOption.closest('label');
          isTarget = (togg === targetOption) || 
                     togg.contains(targetOption) || 
                     targetOption.contains(togg) || 
                     (toggLabel && targetLabel && toggLabel === targetLabel);
        }
        
        const isChecked = togg.getAttribute('aria-checked') === 'true';
        const performClick = () => {
          const parentLabel = togg.closest('label');
          if (parentLabel) parentLabel.click();
          else triggerClick(togg);
        };

        if (isTarget && !isChecked) {
          performClick();
        } else if (!isTarget && isChecked) {
          if (togg.getAttribute('role') === 'checkbox') {
            performClick();
          }
        }
      });
    }
  });
}

function getPartialMatchValue(dataMap, keyword) {
  for (let key in dataMap) {
    if (key.includes(keyword)) return dataMap[key];
  }
  return null;
}
