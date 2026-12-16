import express from 'express';
import { getDB } from '../db.js';
import { verifyToken } from '../middleware/auth.js';

const router = express.Router();

// 1. GET ALL SUBJECTS FOR A USER
router.get('/', verifyToken, async (req, res) => {
  try {
    const userId = req.user?.userId;
    if (!userId) {
      return res.status(401).json({ error: 'Invalid user session. Please log in again.' });
    }

    const db = getDB();

    const result = await db.query(
      'SELECT * FROM subjects WHERE user_id = $1 ORDER BY id ASC',
      [userId]
    );

    if (result.rows.length > 0) {
      return res.json(result.rows);
    }

    // Ensure every valid user has at least one real subject row in PostgreSQL
    const userCheck = await db.query('SELECT id FROM users WHERE id = $1', [userId]);
    if (userCheck.rows.length === 0) {
      return res.status(401).json({ error: 'User session is no longer valid. Please log in again.' });
    }

    const inserted = await db.query(
      'INSERT INTO subjects (user_id, title, exam_date) VALUES ($1, $2, $3) RETURNING *',
      [userId, 'Default Subject', null]
    );

    return res.json(inserted.rows);
  } catch (e) {
    return res.status(500).json({ error: e.message });
  }
});

// 2. CREATE A NEW SUBJECT
router.post('/', verifyToken, async (req, res) => {
  try {
    const { title, exam_date } = req.body || {};
    const db = getDB();

    const currentUserId = req.user?.userId;
    if (!currentUserId) {
      return res.status(401).json({ error: 'Invalid user session. Please log in again.' });
    }

    if (typeof title !== 'string' || title.trim().length === 0) {
      return res.status(400).json({ error: 'Subject title is required.' });
    }

    const cleanTitle = title.trim();
    const result = await db.query(
      'INSERT INTO subjects (user_id, title, exam_date) VALUES ($1, $2, $3) RETURNING *',
      [currentUserId, cleanTitle, exam_date ?? null]
    );

    const created = result.rows[0];
    return res.status(201).json({
      message: 'Subject created successfully!',
      subjectId: created.id,
      subject: created,
      title: created.title,
      exam_date: created.exam_date
    });
  } catch (e) {
    if (e.code === '23503') {
      return res.status(401).json({ error: 'User session is no longer valid. Please log in again.' });
    }
    return res.status(500).json({ error: e.message });
  }
});

export default router;
