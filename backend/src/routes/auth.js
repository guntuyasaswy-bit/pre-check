import express from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { getDB } from '../db.js';

const router = express.Router();
const JWT_SECRET = process.env.JWT_SECRET || 'prepcheck_super_secret_key';

// 1. REGISTER ROUTE
router.post('/register', async (req, res) => {
  try {
    const { name, email, password } = req.body || {};
    const db = getDB();

    if (typeof email !== 'string' || typeof password !== 'string' || !email.trim() || !password) {
      return res.status(400).json({ error: 'Email and password are required.' });
    }

    const normalizedEmail = email.trim().toLowerCase();

    // Check if user already exists (case-insensitive for any pre-normalization rows)
    const existingResult = await db.query(
      'SELECT id FROM users WHERE LOWER(TRIM(email)) = $1',
      [normalizedEmail]
    );
    if (existingResult.rows.length > 0) {
      return res.status(400).json({ error: 'Email already registered.' });
    }

    // Hash the password
    const saltRounds = 10;
    const passwordHash = await bcrypt.hash(password, saltRounds);

    // Insert user into PostgreSQL database
    const insertResult = await db.query(
      'INSERT INTO users (name, email, password_hash) VALUES ($1, $2, $3) RETURNING id',
      [name?.trim() || 'Student', normalizedEmail, passwordHash]
    );

    res.status(201).json({
      message: 'User registered successfully!',
      userId: insertResult.rows[0].id
    });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// 2. LOGIN ROUTE
router.post('/login', async (req, res) => {
  try {
    const { email, password } = req.body || {};
    const db = getDB();

    if (typeof email !== 'string' || typeof password !== 'string' || !email.trim() || !password) {
      return res.status(400).json({ error: 'Invalid email or password.' });
    }

    const normalizedEmail = email.trim().toLowerCase();

    // Find user by email (case-insensitive for any pre-normalization rows)
    const userResult = await db.query(
      'SELECT * FROM users WHERE LOWER(TRIM(email)) = $1',
      [normalizedEmail]
    );
    const user = userResult.rows[0];
    if (!user) {
      return res.status(400).json({ error: 'Invalid email or password.' });
    }

    // Compare passwords
    const isMatch = await bcrypt.compare(password, user.password_hash);
    if (!isMatch) {
      return res.status(400).json({ error: 'Invalid email or password.' });
    }

    // Generate JWT Token
    const token = jwt.sign({ userId: user.id, email: user.email }, JWT_SECRET, { expiresIn: '7d' });

    res.json({
      message: 'Login successful!',
      token,
      user: { id: user.id, name: user.name, email: user.email }
    });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

export default router;
