import { ChromaClient } from 'chromadb';

function createChromaClient() {
  if (process.env.CHROMA_URL) {
    return new ChromaClient({ path: process.env.CHROMA_URL });
  }

  const host = process.env.CHROMA_HOST || 'localhost';
  const port = Number(process.env.CHROMA_PORT) || 8000;
  const ssl = process.env.CHROMA_SSL === 'true';

  return new ChromaClient({ host, port, ssl });
}

const chroma = createChromaClient();
const COLLECTION_NAME = 'prepcheck_notes';

async function getNotesCollection() {
  return await chroma.getOrCreateCollection({ name: COLLECTION_NAME });
}

export async function storePdfTextInChroma(noteId, subjectId, userId, text) {
  try {
    const collection = await getNotesCollection();

    const chunkSize = 500;
    const chunks = [];
    for (let i = 0; i < text.length; i += chunkSize) {
      chunks.push(text.substring(i, i + chunkSize));
    }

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
    console.error('Error storing vectors in ChromaDB:', error.message);
  }
}

export async function queryChromaNotes(topic, { subjectId, userId } = {}, nResults = 5) {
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

  return docs
    .map((doc, index) => ({
      id: ids[index],
      text: doc,
      metadata: metas[index] || {}
    }))
    .filter((item) => typeof item.text === 'string' && item.text.trim().length > 0);
}

export async function deleteNoteFromChroma(noteId) {
  const collection = await getNotesCollection();
  await collection.delete({
    where: { noteId: String(noteId) }
  });
}
