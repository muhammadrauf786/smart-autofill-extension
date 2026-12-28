let filteredRecords = [];
let submittedIds = [];       // Per-form submitted IDs
let currentFormType = "Unknown";
let totalRecords = 0;
let storageKey = 'submittedIds_Unknown'; // Per-form storage key

// Load submitted IDs and check auto-pilot state
chrome.storage.local.get(null, function(result) {
  // Check auto-pilot state
  detectFormAndPopulate(result);
  if (result.autoPilot) showAutoPilotRunning();
});

function getStorageKey(formType) {
  return `submitted_${formType}`; // e.g. submitted_ECCE_Teacher
}

function showStatus(msg, type) {
  const el = document.getElementById('status');
  el.textContent = msg;
  el.className = type ? `status-${type}` : '';
}

function showAutoPilotRunning() {
  document.getElementById('autoPilotBtn').style.display = 'none';
  document.getElementById('fillBtn').disabled = true;
  document.getElementById('stopBtn').style.display = 'block';
  document.getElementById('progressBar').style.display = 'block';
  showStatus('🤖 Auto-Pilot is running...', 'info');
}

function hideAutoPilotRunning() {
  document.getElementById('autoPilotBtn').style.display = '';
  document.getElementById('fillBtn').disabled = false;
  document.getElementById('stopBtn').style.display = 'none';
  document.getElementById('progressBar').style.display = 'none';
}

function detectFormAndPopulate(preloadedStorage) {
  chrome.tabs.query({ active: true, currentWindow: true }, function(tabs) {
    if (tabs[0] && tabs[0].url && tabs[0].url.includes("docs.google.com/forms")) {
      chrome.tabs.sendMessage(tabs[0].id, { action: "detect_form" }, function(response) {
        if (!chrome.runtime.lastError && response && response.formType) {
          currentFormType = response.formType;
        }
        storageKey = getStorageKey(currentFormType);
        submittedIds = preloadedStorage[storageKey] || [];
        loadJsonDataForForm();
      });
    } else {
      currentFormType = "Not a Form";
      storageKey = getStorageKey(currentFormType);
      submittedIds = preloadedStorage ? (preloadedStorage[storageKey] || []) : [];
      loadJsonDataForForm();
    }
  });
}

async function loadJsonDataForForm() {
  filteredRecords = [];
  
  if (currentFormType === "Unknown" || currentFormType === "Not a Form") {
    document.getElementById('stats').innerHTML = `
      Form Type: <strong>${currentFormType}</strong><br>
      Please open a recognized form or click a form button below.`;
    document.getElementById('fillBtn').disabled = true;
    document.getElementById('autoPilotBtn').disabled = true;
    return;
  }

  const url = chrome.runtime.getURL(`${currentFormType}/data.json`);
  
  try {
    const response = await fetch(url);
    if (response.ok) {
      const data = await response.json();
      totalRecords = data.length;
      // Filter using PER-FORM submitted IDs
      filteredRecords = data.filter(record => !submittedIds.includes(record.id));
      populateDropdown();
    } else {
      document.getElementById('stats').innerHTML = `Form Type: <strong>${currentFormType.replace(/_/g, ' ')}</strong><br>No data file found.`;
      document.getElementById('fillBtn').disabled = true;
      document.getElementById('autoPilotBtn').disabled = true;
    }
  } catch(e) {
    document.getElementById('stats').innerHTML = `Error loading data for ${currentFormType.replace(/_/g, ' ')}.`;
  }
}

function populateDropdown() {
  const select = document.getElementById('recordSelect');
  select.innerHTML = '';
  
  if (filteredRecords.length === 0) {
    let option = document.createElement('option');
    option.textContent = 'All records submitted! ✅';
    select.appendChild(option);
    select.disabled = true;
    document.getElementById('fillBtn').disabled = true;
    document.getElementById('autoPilotBtn').disabled = true;
  } else {
    filteredRecords.forEach((record, index) => {
      let name = "Unknown";
      for (let key in record) {
        if (key.toLowerCase().includes("name")) { name = record[key]; break; }
      }
      let option = document.createElement('option');
      option.value = index;
      option.textContent = `ID: ${record.id} - ${name}`;
      select.appendChild(option);
    });
    select.disabled = false;
    document.getElementById('fillBtn').disabled = false;
    document.getElementById('autoPilotBtn').disabled = false;
  }

  const submitted = submittedIds.length;
  const pending = filteredRecords.length;
  const pct = totalRecords > 0 ? Math.round((submitted / totalRecords) * 100) : 0;

  document.getElementById('stats').innerHTML = `
    Form: <strong>${currentFormType.replace(/_/g, ' ')}</strong><br>
    ✅ Submitted: <strong>${submitted}</strong> &nbsp;|&nbsp;
    ⏳ Pending: <strong>${pending}</strong> &nbsp;|&nbsp;
    📊 ${pct}% done
  `;
  document.getElementById('progressFill').style.width = pct + '%';
}

// ---- Manual Fill ----
document.getElementById('fillBtn').addEventListener('click', async () => {
  if (filteredRecords.length === 0) return;
  const selectedIndex = document.getElementById('recordSelect').value;
  const recordToFill = filteredRecords[selectedIndex];

  let [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (tab && tab.url && tab.url.includes("docs.google.com/forms")) {
    showStatus('Filling and submitting...', 'info');
    document.getElementById('fillBtn').disabled = true;
    
    chrome.tabs.sendMessage(tab.id, { action: "fill_form", data: recordToFill }, (response) => {
      if (chrome.runtime.lastError) {
        showStatus('Error: Please refresh the form page.', 'error');
        document.getElementById('fillBtn').disabled = false;
      } else if (response && response.status === "error") {
        showStatus('Failed: Required fields missing.', 'error');
        document.getElementById('fillBtn').disabled = false;
      } else {
        showStatus('✅ Submitted! Loading next record...', 'success');
        // Save per-form submitted ID
        submittedIds.push(recordToFill.id);
        const saveObj = {};
        saveObj[storageKey] = submittedIds;
        chrome.storage.local.set(saveObj, () => {
          loadJsonDataForForm();
        });
      }
    });
  } else {
    alert("Please open a Google Form page first!");
  }
});

// ---- Auto-Pilot Start ----
document.getElementById('autoPilotBtn').addEventListener('click', async () => {
  let [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab || !tab.url || !tab.url.includes("docs.google.com/forms")) {
    alert("Please open a Google Form first, then click Auto-Pilot!");
    return;
  }
  
  // Save auto-pilot ON with form type — content.js will handle everything
  await chrome.storage.local.set({ 
    autoPilot: true, 
    autoPilotFormType: currentFormType,
    autoPilotCurrentId: null 
  });
  showAutoPilotRunning();
  showStatus('🤖 Auto-Pilot started! Reloading form...', 'info');
  
  // Reload the tab — content.js will auto-fill when the page loads
  chrome.tabs.reload(tab.id);
  window.close();
});

// ---- Auto-Pilot Stop ----
document.getElementById('stopBtn').addEventListener('click', async () => {
  await chrome.storage.local.set({ autoPilot: false, autoPilotCurrentId: null });
  hideAutoPilotRunning();
  showStatus('⏹ Auto-Pilot stopped.', 'error');
  loadJsonDataForForm();
});

// ---- Reset Tracking (this form only) ----
document.getElementById('resetBtn').addEventListener('click', () => {
  const formName = currentFormType.replace(/_/g, ' ');
  if (confirm(`Reset tracking for "${formName}" only?\n\nThis will mark all ${submittedIds.length} submitted records as pending again.`)) {
    submittedIds = [];
    const saveObj = { autoPilot: false, autoPilotCurrentId: null };
    saveObj[storageKey] = [];
    chrome.storage.local.set(saveObj, () => {
      hideAutoPilotRunning();
      loadJsonDataForForm();
      showStatus('Tracking reset for this form.', 'info');
    });
  }
});

// ---- Open Form Buttons ----
const FORM_LINKS = {
  openECCE:      "https://docs.google.com/forms/d/e/1FAIpQLSejjEEKwPdT-PTmnqsHvyGsFjhpCU9Y-gwqFkPPjm9srt1rDg/viewform",
  openHead:      "https://docs.google.com/forms/d/e/1FAIpQLSc3wk0pB1pBqvOxm3l_6Qi53WgoPIv-fpYjwszqqXJF_G3SIw/viewform",
  openCaregiver: "https://docs.google.com/forms/d/e/1FAIpQLSd-uZSR9CS7eX5tn0agJpchMC4Z0ieLdQ5mijo984jS9ItU3g/viewform"
};

for (let [btnId, url] of Object.entries(FORM_LINKS)) {
  document.getElementById(btnId).addEventListener('click', () => {
    chrome.tabs.create({ url: url });
  });
}
