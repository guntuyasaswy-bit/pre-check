import express from 'express';
import { getDB } from '../db.js';
import { verifyToken } from '../middleware/auth.js';

const router = express.Router();

// 1. GET ALL SUBJECTS FOR A USER
router.get('/', verifyToken, async (req, res) => {
  try {
    const userId = req.user?.userId || req.query.userId || 1;
    const db = getDB();

    const result = await db.query(
      'SELECT * FROM subjects WHERE user_id = $1 ORDER BY id ASC',
      [userId]
    );
    res.json(result.rows);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// 2. CREATE A NEW SUBJECT
router.post('/', verifyToken, async (req, res) => {
  try {
    const { title, exam_date, userId } = req.body;
    const db = getDB();

    const currentUserId = req.user?.userId || userId || 1;

    const result = await db.query(
      'INSERT INTO subjects (user_id, title, exam_date) VALUES ($1, $2, $3) RETURNING id',
      [currentUserId, title, exam_date ?? null]
    );

    res.status(201).json({
      message: 'Subject created successfully!',
      subjectId: result.rows[0].id,
      title,
      exam_date
    });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

export default router;
