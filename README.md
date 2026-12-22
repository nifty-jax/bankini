# Mini Dashboard – Assets & Trading (Admin-mediated)

Client-side family dashboard that shows asset price charts and lets the admin execute buy/sell trades on behalf of users.

## What’s new

- **Assets** (formerly “tabs”): each has a stable `id`, a display `label`, and a price history array.
- **EUR** is pure cash (no chart). All other assets live in the assets JSONBin.
- **User balances**: `{ EUR: number, [assetId]: number }` – whole numbers only.
- **Trading**: only the admin can execute trades (security model unchanged). Users see their portfolio and holdings.
- **Reprice all**: one button that adds a random delta (−20 … +20) to every asset’s last price and appends it.
- **Christmas theme**: automatically active in December (snow + red accent + 🎅).

## Files

| File        | Role                                      |
|-------------|-------------------------------------------|
| `index.html`| Markup                                    |
| `styles.css`| Light/dark + Christmas seasonal styles    |
| `app.js`    | All application logic                     |
| `config.js` | Your bin IDs + encrypted master key       |

## Data shapes

### Assets bin (array)

```json
[
  { "id": "btc", "label": "Bitcoin", "data": [42000, 43150, 42800] },
  { "id": "gold", "label": "Goud", "data": [2100, 2125] }
]
```

Legacy `{ "name": "…", "data": […] }` is still accepted and migrated (name → both id & label).

### Users bin

```json
{
  "users": [
    {
      "username": "mama",
      "active": true,
      "balances": {
        "EUR": 10000,
        "btc": 1,
        "gold": 5
      }
    }
  ]
}
```

Set initial balances manually in the JSONBin. No deposit/withdraw UI.

## How trading works (Option A)

1. User logs in → sees portfolio summary (EUR + invested + total) and per-asset holdings.
2. Admin opens the **Admin** tab → **Trade uitvoeren**.
3. Select user, asset, buy/sell, whole quantity → preview → execute.
4. Trade is applied at the **last price** of the asset and saved to the users bin.

## Repricing

Admin → **Herprijs alle assets**.  
For each asset: `newPrice = max(0.01, lastPrice + random(-20, +20))` (rounded to 2 decimals), then append and save.

## Config

Copy `config.js` and fill in:

- `assetsBinId` (or legacy `tabsBinId`)
- `usersBinId`
- `encryptedMasterKey` (same PBKDF2 + AES-GCM scheme as before)
- `fixedAdminUsername` (default `"admin"`)

## Security notes

- Only the admin ever holds the write key (decrypted into memory after password).
- Regular users remain read-only against JSONBin.
- Trades are therefore admin-mediated by design.
