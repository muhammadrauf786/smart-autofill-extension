// Background Service Worker
// Handles Google Sheets API authentication via Service Account JWT

// ---- Sheet IDs for each form's response spreadsheet ----
// These sheets must be shared with: your-service-account@your-project.iam.gserviceaccount.com
const SHEET_IDS = {
  "ECCE_Teacher": "YOUR_SHEET_ID",
  "Head_Teacher": "YOUR_SHEET_ID",
  "Caregiver": "YOUR_SHEET_ID"
};

// Name column in each sheet (Google Form responses: A=Timestamp, B=First answer=Name)
const NAME_COLUMN = {
  "ECCE_Teacher": "B",
  "Head_Teacher":  "B",
  "Caregiver":     "B"
};

let cachedToken = null;
let tokenExpiry = 0;

// ---- JWT Signing using Web Crypto API ----
async function getAccessToken() {
  // Return cached token if still valid
  if (cachedToken && Date.now() < tokenExpiry - 60000) {
    return cachedToken;
  }

  // Load service account credentials
  const credUrl = chrome.runtime.getURL('service_account.json');
  const resp = await fetch(credUrl);
  const creds = await resp.json();

  const now = Math.floor(Date.now() / 1000);
  const header = { alg: "RS256", typ: "JWT" };
  const claim = {
    iss: creds.client_email,
    scope: "https://www.googleapis.com/auth/spreadsheets.readonly",
    aud: "https://oauth2.googleapis.com/token",
    iat: now,
    exp: now + 3600
  };

  const b64url = (obj) => btoa(JSON.stringify(obj))
    .replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');

  const signingInput = `${b64url(header)}.${b64url(claim)}`;

  // Import private key
  const pemKey = creds.private_key
    .replace('-----BEGIN PRIVATE KEY-----', '')
    .replace('-----END PRIVATE KEY-----', '')
    .replace(/\s/g, '');
  const keyDer = Uint8Array.from(atob(pemKey), c => c.charCodeAt(0));

  const cryptoKey = await crypto.subtle.importKey(
    "pkcs8",
    keyDer.buffer,
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["sign"]
  );

  const encoder = new TextEncoder();
  const signature = await crypto.subtle.sign(
    "RSASSA-PKCS1-v1_5",
    cryptoKey,
    encoder.encode(signingInput)
  );

  const sigB64 = btoa(String.fromCharCode(...new Uint8Array(signature)))
    .replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');

  const jwt = `${signingInput}.${sigB64}`;

  // Exchange JWT for access token
  const tokenResp = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: `grant_type=urn%3Aietf%3Aparams%3Aoauth%3Agrant-type%3Ajwt-bearer&assertion=${jwt}`
  });

  const tokenData = await tokenResp.json();
  if (tokenData.error) {
    throw new Error(`Token error: ${tokenData.error} - ${tokenData.error_description}`);
  }

  cachedToken = tokenData.access_token;
  tokenExpiry = Date.now() + (tokenData.expires_in * 1000);
  return cachedToken;
}

// ---- Fetch existing names from Google Sheet ----
async function getSubmittedNamesFromSheet(formType) {
  const sheetId = SHEET_IDS[formType];
  if (!sheetId || sheetId.startsWith("REPLACE")) {
    return null; // Sheet ID not configured yet
  }

  try {
    const token = await getAccessToken();
    const nameCol = NAME_COLUMN[formType] || "B";
    const range = `${nameCol}2:${nameCol}10000`; // Read name column, skip header

    const url = `https://sheets.googleapis.com/v4/spreadsheets/${sheetId}/values/${encodeURIComponent(range)}`;
    const resp = await fetch(url, {
      headers: { Authorization: `Bearer ${token}` }
    });

    if (!resp.ok) {
      const err = await resp.json();
      throw new Error(`Sheets API error: ${err.error?.message}`);
    }

    const data = await resp.json();
    const names = (data.values || [])
      .flat()
      .map(n => n.toLowerCase().trim().replace(/\s+/g, ' '))
      .filter(n => n.length > 0);

    return names;
  } catch(e) {
    console.error("Sheets API error:", e);
    return null; // Fall back gracefully
  }
}

// ---- Message Listener from Content Scripts ----
chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (request.action === "check_sheet") {
    getSubmittedNamesFromSheet(request.formType)
      .then(names => sendResponse({ success: true, names: names }))
      .catch(err => sendResponse({ success: false, error: err.message }));
    return true; // Keep channel open for async
  }
});
