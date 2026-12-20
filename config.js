window.DASHBOARD_CONFIG = {
  tabsBinId: "6b27f3081b791d55a100e334",
  usersBinId: "6b27fb251b791d55a100ee93",
  ttlMs: 5 * 60 * 1000,

  // 1 vaste admin-gebruiker (enige met beheerrechten)
  fixedAdminUsername: "admin",

  // Plak hier de JSON-output uit encrypt.html
  encryptedMasterKey: {
    "version": 1,
    "kdf": "PBKDF2-SHA256",
    "iterations": 250000,
    "salt": "Whm+XyEI/SwpRNjONR9eOg==",
    "iv": "1TUPkTff5SXPEg+M",
    "ciphertext": "MEz9rtKccBEHLCHSZnNJlEjn34IZpLzvH2DQQ3d+gt5rLBzACjoE8So450Q38Ju+Hnva2gi87xWQVX4s1rqPrZcoOts9P4vVP9dhNg=="
  }
};