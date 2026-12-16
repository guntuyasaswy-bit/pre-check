import { ChromaClient } from 'chromadb';
import { getDB } from './db.js';

const COLLECTION_NAME = 'prepcheck_notes';
let chromaClient = null;

function shouldUseChroma() {
  const isProd = Boolean(process.env.RENDER || process.env.NODE_ENV === 'production');
  if (process.env.CHROMA_URL) {
    if (isProd && (process.env.CHROMA_URL.includes('localhost') || process.env.CHROMA_URL.includes('127.0.0.1'))) {
      return false;
    }
    return true;
  }
  if (process.env.CHROMA_HOST) {
    if (isProd && (process.env.CHROMA_HOST === 'localhost' || process.env.CHROMA_HOST === '127.0.0.1')) {
      return false;
    }
    return true;
  }
  return !isProd;
}

function getChromaClient() {
  if (chromaClient) return chromaClient;

  if (process.env.CHROMA_URL) {
    try {
      const parsed = new URL(process.env.CHROMA_URL);
      const ssl = parsed.protocol === 'https:';
      const port = parsed.port ? Number(parsed.port) : ssl ? 443 : 8000;
      chromaClient = new ChromaClient({
        host: parsed.hostname,
        port,
        ssl
      });
      return chromaClient;
    } catch {
      chromaClient = new ChromaClient({ path: process.env.CHROMA_URL });
      return chromaClient;
    }
  }

  const host = process.env.CHROMA_HOST || 'localhost';
  const port = Number(process.env.CHROMA_PORT) || 8000;
  const ssl = process.env.CHROMA_SSL === 'true';

  chromaClient = new ChromaClient({ host, port, ssl });
  return chromaClient;
}

async function getNotesCollection() {
  return await getChromaClient().getOrCreateCollection({ name: COLLECTION_NAME });
}

function splitTextIntoChunks(text, chunkSize = 500) {
  const chunks = [];
  for (let i = 0; i < text.length; i += chunkSize) {
    const chunk = text.substring(i, i + chunkSize);
    if (chunk.trim().length > 0) {
      chunks.push(chunk);
    }
  }
  return chunks;
}

async function storeChunksInPostgres(noteId, subjectId, userId, chunks) {
  const db = getDB();
  await db.query('DELETE FROM note_chunks WHERE note_id = $1', [Number(noteId)]);

  if (chunks.length === 0) return;

  const batchSize = 500;
  for (let start = 0; start < chunks.length; start += batchSize) {
    const batch = chunks.slice(start, start + batchSize);
    const values = [];
    const placeholders = batch.map((chunk, offset) => {
      const base = offset * 5;
      values.push(Number(noteId), Number(subjectId), Number(userId), start + offset, chunk);
      return `($${base + 1}, $${base + 2}, $${base + 3}, $${base + 4}, $${base + 5})`;
    });

    await db.query(
      `INSERT INTO note_chunks (note_id, subject_id, user_id, chunk_index, content)
       VALUES ${placeholders.join(', ')}`,
      values
    );
  }
}

function scoreChunk(content, phrase, keywords) {
  const lower = content.toLowerCase();
  let score = 0;

  if (phrase && lower.includes(phrase)) {
    score += 10;
  }

  for (const kw of keywords) {
    if (!lower.includes(kw)) continue;
    score += 3;
    let idx = lower.indexOf(kw);
    while (idx !== -1) {
      score += 1;
      idx = lower.indexOf(kw, idx + kw.length);
    }
  }

  return score;
}

async function queryChunksFromPostgres(topic, { subjectId, userId } = {}, nResults = 5) {
  const db = getDB();
  const conditions = [];
  const params = [];

  if (userId !== undefined && userId !== null && String(userId).trim() !== '') {
    params.push(Number(userId));
    conditions.push(`user_id = $${params.length}`);
  }
  if (subjectId !== undefined && subjectId !== null && String(subjectId).trim() !== '') {
    params.push(Number(subjectId));
    conditions.push(`subject_id = $${params.length}`);
  }

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const result = await db.query(
    `SELECT note_id, subject_id, user_id, chunk_index, content
     FROM note_chunks
     ${whereClause}
     ORDER BY note_id DESC, chunk_index ASC`,
    params
  );

  if (result.rows.length === 0) {
    return [];
  }

  const phrase = String(topic || '').trim().toLowerCase();
  const rawTokens = phrase.match(/[a-z0-9]+/g) || [];
  const filtered = rawTokens.filter((t) => t.length >= 2);
  const keywords = [...new Set(filtered.length > 0 ? filtered : rawTokens)];

  const ranked = result.rows
    .map((row) => ({
      row,
      score: scoreChunk(row.content, phrase, keywords)
    }))
    .sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      if (a.row.note_id !== b.row.note_id) return b.row.note_id - a.row.note_id;
      return a.row.chunk_index - b.row.chunk_index;
    })
    .slice(0, nResults);

  return ranked.map(({ row }) => ({
    id: `note_${row.note_id}_chunk_${row.chunk_index}`,
    text: row.content,
    metadata: {
      noteId: String(row.note_id),
      subjectId: String(row.subject_id),
      userId: String(row.user_id)
    }
  }));
}

export async function storePdfTextInChroma(noteId, subjectId, userId, text) {
  const chunks = splitTextIntoChunks(text, 500);
  if (chunks.length === 0) return;

  await storeChunksInPostgres(noteId, subjectId, userId, chunks);

  if (!shouldUseChroma()) {
    return;
  }

  try {
    const collection = await getNotesCollection();
    const ids = chunks.map((_, index) => `note_${noteId}_chunk_${index}`);
    const metadatas = chunks.map(() => ({
      noteId: String(noteId),
      subjectId: String(subjectId),
      userId: String(userId)
    }));

    await collection.add({
      ids,
      documents: chunks,
      metadatas
    });

    console.log(`Stored ${chunks.length} chunks in ChromaDB for note ${noteId}`);
  } catch (error) {
    console.warn('ChromaDB unavailable during indexing, using PostgreSQL chunks:', error.message);
  }
}

export async function queryChromaNotes(topic, { subjectId, userId } = {}, nResults = 5) {
  if (shouldUseChroma()) {
    try {
      const collection = await getNotesCollection();

      const filters = [];
      if (userId !== undefined && userId !== null && String(userId).trim() !== '') {
        filters.push({ userId: String(userId) });
      }
      if (subjectId !== undefined && subjectId !== null && String(subjectId).trim() !== '') {
        filters.push({ subjectId: String(subjectId) });
      }

      const queryOptions = {
        queryTexts: [topic],
        nResults
      };

      if (filters.length === 1) {
        queryOptions.where = filters[0];
      } else if (filters.length > 1) {
        queryOptions.where = { $and: filters };
      }

      const results = await collection.query(queryOptions);

      const docs = results.documents?.[0] || [];
      const metas = results.metadatas?.[0] || [];
      const ids = results.ids?.[0] || [];

      const chromaMatches = docs
        .map((doc, index) => ({
          id: ids[index],
          text: doc,
          metadata: metas[index] || {}
        }))
        .filter((item) => typeof item.text === 'string' && item.text.trim().length > 0);

      if (chromaMatches.length > 0) {
        return chromaMatches;
      }
    } catch (error) {
      console.warn('ChromaDB unavailable during query, falling back to PostgreSQL:', error.message);
    }
  }

  return await queryChunksFromPostgres(topic, { subjectId, userId }, nResults);
}

export async function deleteNoteFromChroma(noteId) {
  try {
    const db = getDB();
    await db.query('DELETE FROM note_chunks WHERE note_id = $1', [Number(noteId)]);
  } catch (error) {
    console.warn('Error deleting note chunks from PostgreSQL:', error.message);
  }

  if (!shouldUseChroma()) {
    return;
  }

  try {
    const collection = await getNotesCollection();
    await collection.delete({
      where: { noteId: String(noteId) }
    });
  } catch (error) {
    console.warn('ChromaDB unavailable during delete:', error.message);
  }
}
