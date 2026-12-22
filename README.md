# Bankini

Client-side family banking/asset dashboard. Users view prices and their portfolio; the admin executes all write operations (trades, deposits, withdrawals, asset management).

## Features

- **Assets** with stable `id`, display `label`, and integer price history
- **EUR** as pure cash (no chart)
- **User balances**: whole numbers only (`{ EUR, [assetId]: qty }`)
- **Admin-mediated transactions**: buy, sell, deposit EUR, withdraw EUR
- **Reprice all**: random delta −20…+20, rounded to whole euros (min 1)
- **Christmas theme** in December
- **Split admin menu**: Assets · Transacties · Gebruikers (under an “Admin” section label)

## Files

| File         | Role                                   |
|--------------|----------------------------------------|
| `index.html` | Markup                                 |
| `styles.css` | Light/dark + Christmas styles          |
| `app.js`     | Application logic                      |
| `config.js`  | Bin IDs + encrypted master key         |

## Data shapes

### Assets bin (array)

```json
[
  { "id": "btc", "label": "Bitcoin", "data": [42000, 43150, 42800] },
  { "id": "gold", "label": "Goud", "data": [2100, 2125] }
]
```

All prices are whole euros.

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

## Config

Fill in `config.js`:

- `assetsBinId`
- `usersBinId`
- `encryptedMasterKey`
- `fixedAdminUsername` (default `"admin"`)

## Security

Only the admin holds the write key (decrypted into memory after password). Regular users are read-only. All balance changes go through the admin **Transacties** screen.
