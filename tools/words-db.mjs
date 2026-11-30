#!/usr/bin/env node
// Loads every src/subjects/*.ts pool into in-memory node:sqlite as table words(word, len, subject, category).
// npx tsx tools/words-db.mjs [SQL]   prints the overlap summary, or one query's rows as a table.

import { DatabaseSync } from 'node:sqlite';
import { readdirSync } from 'node:fs';

const SUBJECTS_DIR = new URL('../src/subjects/', import.meta.url);

/** One row per word per subject.
 * @typedef {{category:string, subject:string, word:string, len:number}} WordRow */

/** Every src/subjects/*.ts pool on disk, flattened into rows. @returns {Promise<WordRow[]>} */
async function loadRows() {
  /** @type {WordRow[]} */
  const rows = [];
  const files = readdirSync(SUBJECTS_DIR).filter((f) => f.endsWith('.ts'));
  for (const file of files) {
    const category = file.slice(0, -3);
    const mod = await import(new URL(file, SUBJECTS_DIR).href);
    for (const [subject, raw] of Object.entries(mod.WORDS)) {
      for (const word of raw.split(',')) {
        rows.push({ category, subject, word, len: word.length });
      }
    }
  }
  return rows;
}

/** Builds the in-memory words table and loads it.
 * @param {WordRow[]} rows @returns {DatabaseSync} */
function buildDb(rows) {
  const db = new DatabaseSync(':memory:');
  db.exec(`
    CREATE TABLE words (
      category TEXT NOT NULL,
      subject  TEXT NOT NULL,
      word     TEXT NOT NULL,
      len      INTEGER NOT NULL
    );
    CREATE INDEX idx_words_word ON words(word);
    CREATE INDEX idx_words_subject ON words(subject);
    CREATE INDEX idx_words_category ON words(category);
  `);
  const insert = db.prepare('INSERT INTO words (category, subject, word, len) VALUES (?, ?, ?, ?)');
  db.exec('BEGIN');
  for (const r of rows) insert.run(r.category, r.subject, r.word, r.len);
  db.exec('COMMIT');
  return db;
}

/** Prints rows as a plain aligned table. @param {Record<string, unknown>[]} rows */
function printTable(rows) {
  if (rows.length === 0) {
    console.log('(no rows)');
    return;
  }
  const cols = Object.keys(rows[0]);
  const widths = cols.map((c) => Math.max(c.length, ...rows.map((r) => String(r[c]).length)));
  const line = (cells) => cells.map((c, i) => String(c).padEnd(widths[i])).join('  ');
  console.log(line(cols));
  console.log(widths.map((w) => '-'.repeat(w)).join('  '));
  for (const r of rows) console.log(line(cols.map((c) => r[c])));
}

/** @param {DatabaseSync} db */
function printSummary(db) {
  const totals = /** @type {{categories:number, subjects:number, slots:number, distinctWords:number}} */ (
    db.prepare(`
      SELECT
        COUNT(DISTINCT category) AS categories,
        COUNT(DISTINCT subject)  AS subjects,
        COUNT(*)                 AS slots,
        COUNT(DISTINCT word)     AS distinctWords
      FROM words
    `).get()
  );
  const shared = /** @type {{sharedSlots:number}} */ (
    db.prepare(`
      SELECT COUNT(*) AS sharedSlots FROM words w
      WHERE (SELECT COUNT(DISTINCT subject) FROM words w2 WHERE w2.word = w.word) > 1
    `).get()
  );
  const pct = totals.slots ? ((shared.sharedSlots / totals.slots) * 100).toFixed(1) : '0.0';

  console.log('Word Finder content DB');
  console.log('='.repeat(23));
  console.log(`Categories on disk : ${totals.categories}`);
  console.log(`Subjects           : ${totals.subjects}`);
  console.log(`Word slots         : ${totals.slots}`);
  console.log(`Distinct words     : ${totals.distinctWords}`);
  console.log(`Slots filled by a word used in >1 subject : ${shared.sharedSlots} (${pct}%)`);
  console.log('');

  console.log('Most-repeated words (top 25 by number of distinct subjects):');
  const top = db.prepare(`
    SELECT word, len, COUNT(DISTINCT subject) AS n, GROUP_CONCAT(DISTINCT category) AS categories
    FROM words
    GROUP BY word
    HAVING n > 1
    ORDER BY n DESC, word ASC
    LIMIT 25
  `).all();
  const subjectsFor = db.prepare('SELECT DISTINCT subject FROM words WHERE word = ? ORDER BY subject');
  printTable(top.map((r) => {
    const subjects = subjectsFor.all(r.word).map((s) => s.subject);
    const shown = subjects.slice(0, 5).join(', ') + (subjects.length > 5 ? `, +${subjects.length - 5} more` : '');
    return { word: r.word, len: r.len, subjects: r.n, categories: r.categories, in: shown };
  }));
}

async function main() {
  const rows = await loadRows();
  const db = buildDb(rows);

  const sql = process.argv[2];
  if (sql) {
    try {
      const result = db.prepare(sql).all();
      printTable(result);
    } catch (err) {
      console.error(`Query failed: ${/** @type {Error} */ (err).message}`);
      process.exitCode = 1;
    }
  } else {
    printSummary(db);
  }

  db.close();
}

main();
