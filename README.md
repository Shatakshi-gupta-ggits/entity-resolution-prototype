# Entity Resolution – Step 0 (Full Prototype)

This is a self-contained prototype that implements **Step 0: Find all accounts a user holds (Entity Resolution)** with:
- Deterministic + fuzzy linking
- Confidence scoring and thresholded merges
- Output as a **CustomerEntity graph**
- Interactive **D3.js network visualization**

## What’s inside
- `server.js` – Express API + static server
- `lib/match.js` – core matching, scoring, union-find, graph builder
- `data/sample.json` – 5–6 synthetic people with 10+ multi-bank accounts
- `public/` – static client with D3 force-directed graph
  - `index.html`
  - `app.js`
  - `style.css`

## Install & Run
1) Install Node (>= 18).
2) In a terminal:
```bash
cd entity-resolution-prototype
npm install
npm start
```
3) Open http://localhost:3000 in your browser.

## Using the UI
- Use the sliders to adjust **merge** (e.g., 0.90) and **possible** thresholds (e.g., 0.60).
- Click **Run Resolution** to recompute the entity graph server-side.
- Hover links to see **reasons** contributing to the confidence score.
- Upload your own JSON (array of accounts) to test with your data.

## Data Model (account object)
```jsonc
{
  "accountId": "HDFC-0001",
  "bank": "HDFC",
  "name": "Rohan Mehta",
  "dob": "1996-04-17",
  "pan": "ABCPM1234K",
  "ckycId": "CKYC1234567",
  "aadhaarMasked": "XXXX-XXXX-1234",
  "passport": "N1234567",
  "mobile": "+91 98765 43210",
  "email": "rohan.mehta@gmail.com",
  "deviceFingerprint": "dfp_rohan_1",
  "ip": "49.205.17.33",
  "address": "B-14, Sector 62, Noida, UP",
  "employer": "TCS",
  "upiVpas": ["rohanm@okhdfcbank", "rohan.pay@okaxis"],
  "cards": ["4321", "7788"],               // last4 (example)
  "beneficiaries": ["UPI:vishal@okicici", "AC:ICICI002345"],
  "nameVariant": "Rohan K Mehta"           // optional
}
```

## API
- `GET /api/entities?merge=0.9&possible=0.6` – run resolution on sample data
- `POST /api/resolve?merge=0.9&possible=0.6` – pass your own `[{account}, ...]` to resolve
- `GET /api/sample` – get sample dataset

## Notes
- **Privacy/PSI demo**: we hash identifiers (SHA-256) before pairwise comparison; this is a **demonstration** only, not a cryptographic PSI protocol. In production, consider standardized PSI/Bloom-filter/AA-rails approaches and compliance with RBI, CKYC, and AA frameworks.
- Weights and thresholds are **tunable**. Start conservative (merge ≥ 0.90) and log “possible” edges for analyst review.

MIT License.
