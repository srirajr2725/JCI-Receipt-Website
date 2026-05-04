import Database from 'better-sqlite3';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';

const __dirname =  path.dirname(fileURLToPath(import.meta.url));
const dataDir = path.resolve(process.env.DATA_DIR || path.join(__dirname, '..', 'data'));
if (!fs.existsSync(dataDir)) {
  fs.mkdirSync(dataDir, { recursive: true });
}

const dbPath = path.join(dataDir, 'database.sqlite');
const db = new Database(dbPath);

db.pragma('journal_mode = WAL');

// Initialize schema
db.exec(`
  CREATE TABLE IF NOT EXISTS receipts (
    id TEXT PRIMARY KEY,
    recipientPhone TEXT,
    recipientName TEXT,
    payerName TEXT,
    amount REAL,
    amountWords TEXT,
    monthYear TEXT,
    paymentMethod TEXT,
    receiptNumber TEXT,
    date TEXT,
    createdAt TEXT
  );

  CREATE TABLE IF NOT EXISTS contacts (
    id TEXT PRIMARY KEY,
    name TEXT,
    phone TEXT,
    updatedAt TEXT
  );
`);

// Migration from JSON to SQLite (if needed)
function migrateFromJSON() {
  const receiptsJsonPath = path.join(dataDir, 'receipts.json');
  const contactsJsonPath = path.join(dataDir, 'contacts.json');

  if (fs.existsSync(receiptsJsonPath)) {
    try {
      const raw = fs.readFileSync(receiptsJsonPath, 'utf8');
      const receipts = JSON.parse(raw || '[]');
      if (receipts.length > 0) {
        const count = db.prepare('SELECT COUNT(*) as c FROM receipts').get().c;
        if (count === 0) {
          const insert = db.prepare(`
            INSERT INTO receipts (id, recipientPhone, recipientName, payerName, amount, amountWords, monthYear, paymentMethod, receiptNumber, date, createdAt)
            VALUES (@id, @recipientPhone, @recipientName, @payerName, @amount, @amountWords, @monthYear, @paymentMethod, @receiptNumber, @date, @createdAt)
          `);
          const insertMany = db.transaction((data) => {
            for (const item of data) insert.run(item);
          });
          insertMany(receipts);
          console.log(`Migrated ${receipts.length} receipts from JSON.`);
        }
      }
      fs.renameSync(receiptsJsonPath, receiptsJsonPath + '.bak');
    } catch (e) {
      console.error('Error migrating receipts JSON:', e);
    }
  }

  if (fs.existsSync(contactsJsonPath)) {
    try {
      const raw = fs.readFileSync(contactsJsonPath, 'utf8');
      const contacts = JSON.parse(raw || '[]');
      if (contacts.length > 0) {
        const count = db.prepare('SELECT COUNT(*) as c FROM contacts').get().c;
        if (count === 0) {
          const insert = db.prepare(`
            INSERT INTO contacts (id, name, phone, updatedAt)
            VALUES (@id, @name, @phone, @updatedAt)
          `);
          const insertMany = db.transaction((data) => {
            for (const item of data) insert.run(item);
          });
          insertMany(contacts);
          console.log(`Migrated ${contacts.length} contacts from JSON.`);
        }
      }
      fs.renameSync(contactsJsonPath, contactsJsonPath + '.bak');
    } catch (e) {
      console.error('Error migrating contacts JSON:', e);
    }
  }
}

migrateFromJSON();

export default db;

// DB Helper functions
export const getReceipts = () => {
  return db.prepare('SELECT * FROM receipts ORDER BY createdAt DESC LIMIT 250').all();
};

export const getReceiptById = (id) => {
  return db.prepare('SELECT * FROM receipts WHERE id = ?').get(id);
};

export const insertReceipt = (receipt) => {
  db.prepare(`
    INSERT INTO receipts (id, recipientPhone, recipientName, payerName, amount, amountWords, monthYear, paymentMethod, receiptNumber, date, createdAt)
    VALUES (@id, @recipientPhone, @recipientName, @payerName, @amount, @amountWords, @monthYear, @paymentMethod, @receiptNumber, @date, @createdAt)
  `).run(receipt);
};

export const deleteReceipt = (id) => {
  const result = db.prepare('DELETE FROM receipts WHERE id = ?').run(id);
  return result.changes > 0;
};

export const getContacts = () => {
  return db.prepare('SELECT * FROM contacts ORDER BY updatedAt DESC LIMIT 500').all();
};

export const upsertContact = (contact) => {
  db.prepare(`
    INSERT INTO contacts (id, name, phone, updatedAt)
    VALUES (@id, @name, @phone, @updatedAt)
    ON CONFLICT(id) DO UPDATE SET
      name = excluded.name,
      phone = excluded.phone,
      updatedAt = excluded.updatedAt
  `).run(contact);
};
