/**
 * Sample configuration for the Mini Dashboard.
 * Replace the placeholder values with your real JSONBin IDs and encrypted master key.
 *
 * assetsBinId  → JSONBin that stores the array of assets
 * usersBinId   → JSONBin that stores the array of users (with balances)
 *
 * Expected assets shape (array):
 * [
 *   { id: "btc", label: "Bitcoin", data: [42000, 43100, 41850] },
 *   { id: "gold", label: "Goud", data: [2100, 2125, 2090] }
 * ]
 *
 * Expected users shape:
 * {
 *   users: [
 *     {
 *       username: "mama",
 *       active: true,
 *       balances: { EUR: 10000, btc: 0, gold: 2 }
 *     }
 *   ]
 * }
 */
window.DASHBOARD_CONFIG = {
  assetsBinId: "6b2a825727a63f3294d3e89d",
  // legacy key still accepted for migration
  tabsBinId: "6b2801e01b791d55a100f99c",

  usersBinId: "6b27fb251b791d55a100ee93",

  fixedAdminUsername: "admin",

  /**
   * Result of encrypting your JSONBin Master Key with the admin password.
   * Generate it once offline (PBKDF2 + AES-GCM) and paste the values here.
   */
  encryptedMasterKey: {
    "version": 1,
    "kdf": "PBKDF2-SHA256",
    "iterations": 250000,
    "salt": "O++u6Xx/0KEFj7RhWg8YMA==",
    "iv": "ESSuzUs6Wp2NEprJ",
    "ciphertext": "fOwaznyMjCQWpMDsWcNT1tvucik77RrEKeU/6i9MLhq5eiNlOLkMwChv6txY/L2jJB5XWaDUi5jhyIoEMYK5wpQwWuObl74qp859bw=="
  },

  ttlMs: 5 * 60 * 1000
};
