window.DASHBOARD_CONFIG = {
  tabsBinId: "6b2801e01b791d55a100f99c",
  usersBinId: "6b27fb251b791d55a100ee93",
  ttlMs: 5 * 60 * 1000,

  // 1 vaste admin-gebruiker (enige met beheerrechten)
  fixedAdminUsername: "admin",

  // Plak hier de JSON-output uit encrypt.html
  encryptedMasterKey: {
    "version": 1,
    "kdf": "PBKDF2-SHA256",
    "iterations": 250000,
    "salt": "O++u6Xx/0KEFj7RhWg8YMA==",
    "iv": "ESSuzUs6Wp2NEprJ",
    "ciphertext": "fOwaznyMjCQWpMDsWcNT1tvucik77RrEKeU/6i9MLhq5eiNlOLkMwChv6txY/L2jJB5XWaDUi5jhyIoEMYK5wpQwWuObl74qp859bw=="
    }
};