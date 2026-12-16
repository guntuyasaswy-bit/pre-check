import express from 'express';
import multer from 'multer';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { PDFParse } from 'pdf-parse';
import { verifyToken } from '../middleware/auth.js';
import { getDB } from '../db.js';
import { storePdfTextInChroma } from '../vectorDb.js';

const router = express.Router();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const uploadsDir = path.resolve(__dirname, '../../uploads');
fs.mkdirSync(uploadsDir, { recursive: true });

const upload = multer({
  dest: uploadsDir,
  limits: {
    fileSize: 20 * 1024 * 1024 // 20 MB
  },
  fileFilter: (req, file, cb) => {
    const isPdfMime = file.mimetype === 'application/pdf';
    const isPdfExt = file.originalname?.toLowerCase().endsWith('.pdf');
    if (isPdfMime || isPdfExt) {
      return cb(null, true);
    }
    const err = new Error('Only PDF files are supported.');
    err.status = 400;
    return cb(err);
  }
});

function cleanupTempFile(filePath) {
  if (!filePath) return;
  try {
    if (fs.existsSync(filePath)) {
      fs.unlinkSync(filePath);
    }
  } catch (err) {
    console.warn('Could not clean up uploaded temp file:', err.message);
  }
}

function handleSinglePdfUpload(req, res, next) {
  upload.single('file')(req, res, (err) => {
    if (!err) return next();
    if (err instanceof multer.MulterError) {
      if (err.code === 'LIMIT_FILE_SIZE') {
        return res.status(400).json({ error: 'File size exceeds the 20 MB limit.' });
      }
      return res.status(400).json({ error: err.message });
    }
    return res.status(err.status || 400).json({ error: err.message || 'Invalid file upload.' });
  });
}

// UPLOAD & EXTRACT NOTE ROUTE
router.post('/', verifyToken, handleSinglePdfUpload, async (req, res) => {
  const filePath = req.file?.path;
  try {
    if (!req.file) {
      return res.status(400).json({ error: 'No file uploaded.' });
    }

    const { subject_id } = req.body || {};
    const parsedSubjectId = Number(subject_id);
    if (!Number.isInteger(parsedSubjectId) || parsedSubjectId <= 0) {
      cleanupTempFile(filePath);
      return res.status(400).json({ error: 'Valid numeric subject_id is required.' });
    }

    const db = getDB();

    // Verify subject exists and belongs to the logged-in user
    const subjectCheck = await db.query(
      'SELECT id FROM subjects WHERE id = $1 AND user_id = $2',
      [parsedSubjectId, req.user.userId]
    );
    if (subjectCheck.rows.length === 0) {
      cleanupTempFile(filePath);
      return res.status(404).json({
        error: `Subject #${parsedSubjectId} not found for your account. Please select or create a subject first.`
      });
    }

    const { originalname, size } = req.file;

    // 1. Read the uploaded PDF file from the 'uploads/' folder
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

    if (!extractedText || extractedText.trim().length === 0) {
      cleanupTempFile(filePath);
      return res.status(400).json({
        error: 'Could not extract any text from this PDF. Please upload a text-based PDF (not a scanned image).'
      });
    }

    // 3. Save record to PostgreSQL database
    const result = await db.query(
      'INSERT INTO notes (subject_id, user_id, file_name, file_path, file_size) VALUES ($1, $2, $3, $4, $5) RETURNING id',
      [parsedSubjectId, req.user.userId, originalname, filePath, size]
    );

    const noteId = result.rows[0].id;

    // 4. Chunk and store extracted text in PostgreSQL + ChromaDB (if available) with userId isolation
    await storePdfTextInChroma(noteId, parsedSubjectId, req.user.userId, extractedText);

    return res.status(201).json({
      message: 'File uploaded, text extracted, and indexed successfully!',
      noteId,
      subjectId: parsedSubjectId,
      fileName: originalname,
      extractedTextLength: extractedText.length,
      textSnippet: extractedText.substring(0, 200)
    });
  } catch (e) {
    cleanupTempFile(filePath);
    return res.status(500).json({ error: e.message });
  }
});

export default router;
