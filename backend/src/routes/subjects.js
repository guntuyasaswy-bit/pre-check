import express from 'express';
import { getDB } from '../db.js';
import { verifyToken } from '../middleware/auth.js'

const router = express.Router();

// 1. GET ALL SUBJECTS FOR A USER
router.get('/', verifyToken,async (req, res) => {
  try {
    // For now, we'll accept user_id via query params or headers (we'll hook up JWT middleware soon)
    const userId = req.query.userId || 1; 
    const db = getDB();

    const subjects = await db.all("SELECT * FROM subjects WHERE user_id = ?", [userId]);
    res.json(subjects);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// 2. CREATE A NEW SUBJECT
router.post('/',verifyToken, async (req, res) => {
  try {
    const { title, exam_date, userId } = req.body;
    const db = getDB();

    const currentUserId = userId || 1;

    const result = await db.run(
      "INSERT INTO subjects (user_id, title, exam_date) VALUES (?, ?, ?)",
      [currentUserId, title, exam_date]
    );

    res.status(201).json({
      message: "Subject created successfully!",
      subjectId: result.lastID,
      title,
      exam_date
    });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

export default router;