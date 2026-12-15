import express from 'express';
import fs from 'fs';
import { verifyToken } from '../middleware/auth.js';
import { getDB } from '../db.js';
import { deleteNoteFromChroma } from '../vectorDb.js';

const router = express.Router();

// GET /api/notes (optional ?subject_id=1)
router.get('/', verifyToken, async (req, res) => {
  try {
    const db = getDB();
    const { subject_id } = req.query;

    let result;
    if (subject_id !== undefined && String(subject_id).trim() !== '') {
      result = await db.query(
        `SELECT id, subject_id, file_name, file_size, created_at
         FROM notes
         WHERE user_id = $1 AND subject_id = $2
         ORDER BY id DESC`,
        [req.user.userId, subject_id]
      );
    } else {
      result = await db.query(
        `SELECT id, subject_id, file_name, file_size, created_at
         FROM notes
         WHERE user_id = $1
         ORDER BY id DESC`,
        [req.user.userId]
      );
    }

    return res.status(200).json({ notes: result.rows });
  } catch (error) {
    console.error('GET /api/notes error:', error);
    return res.status(500).json({ error: error.message });
  }
});

// DELETE /api/notes/:id
router.delete('/:id', verifyToken, async (req, res) => {
  try {
    const noteId = Number(req.params.id);
    if (!Number.isInteger(noteId) || noteId <= 0) {
      return res.status(400).json({ error: 'Valid numeric note id is required.' });
    }

    const db = getDB();

    // 1. Fetch note first and verify it belongs to the logged-in user
    const noteResult = await db.query(
      'SELECT id, file_path FROM notes WHERE id = $1 AND user_id = $2',
      [noteId, req.user.userId]
    );
    const note = noteResult.rows[0];

    if (!note) {
      return res.status(404).json({ error: 'Note not found.' });
    }

    // 2. Delete the record from PostgreSQL
    await db.query(
      'DELETE FROM notes WHERE id = $1 AND user_id = $2',
      [noteId, req.user.userId]
    );

    // 3. Delete all indexed chunks for this note from ChromaDB
    await deleteNoteFromChroma(noteId);

    // 4. Remove the uploaded file from disk if present
    if (note.file_path && fs.existsSync(note.file_path)) {
      fs.unlinkSync(note.file_path);
    }

    return res.status(200).json({
      message: 'Note deleted from PostgreSQL and ChromaDB.',
      deletedNoteId: noteId
    });
  } catch (error) {
    console.error('DELETE /api/notes/:id error:', error);
    return res.status(500).json({ error: error.message });
  }
});

export default router;
