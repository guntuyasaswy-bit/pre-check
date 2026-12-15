import express from 'express';
import multer from 'multer';
import fs from 'fs';
import { PDFParse } from 'pdf-parse';
import { verifyToken } from '../middleware/auth.js';
import { getDB } from '../db.js';
import { storePdfTextInChroma } from '../vectorDb.js';

const router = express.Router();
const upload = multer({ dest: 'uploads/' });

// UPLOAD & EXTRACT NOTE ROUTE
router.post('/', verifyToken, upload.single('file'), async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ error: 'No file uploaded.' });
    }

    const { subject_id } = req.body;
    const { originalname, path: filePath, size } = req.file;
    const db = getDB();

    // 1. Read the uploaded PDF file from the temp 'uploads/' folder
    const dataBuffer = fs.readFileSync(filePath);

    // 2. Extract all text content from the PDF using PDFParse
    const parser = new PDFParse({ data: dataBuffer });
    let extractedText = '';
    try {
      const pdfData = await parser.getText();
      extractedText = pdfData.text || '';
    } finally {
      await parser.destroy();
    }

    // 3. Save record to PostgreSQL database
    const result = await db.query(
      'INSERT INTO notes (subject_id, user_id, file_name, file_path, file_size) VALUES ($1, $2, $3, $4, $5) RETURNING id',
      [subject_id, req.user.userId, originalname, filePath, size]
    );

    const noteId = result.rows[0].id;

    // 4. Chunk and store extracted text in ChromaDB with userId isolation
    if (extractedText && extractedText.trim().length > 0) {
      await storePdfTextInChroma(noteId, subject_id, req.user.userId, extractedText);
    }

    return res.status(201).json({
      message: 'File uploaded, text extracted, and indexed in ChromaDB successfully!',
      noteId,
      fileName: originalname,
      extractedTextLength: extractedText.length,
      textSnippet: extractedText.substring(0, 200)
    });
  } catch (e) {
    return res.status(500).json({ error: e.message });
  }
});

export default router;
