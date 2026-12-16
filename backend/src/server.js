import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import authRouter from './routes/auth.js';
import subjectsRouter from './routes/subjects.js';
import uploadRouter from './routes/upload.js';
import aiRouter from './routes/ai.js';
import { initializeDB } from './db.js';
import notesRouter from './routes/notes.js';

const app = express();
const PORT = process.env.PORT || 5001;

const envOrigins = (process.env.FRONTEND_URL || '')
  .split(',')
  .map((url) => url.trim().replace(/\/+$/, ''))
  .filter(Boolean);

// Allow requests from your Vercel frontend (and local dev if needed)
const allowedOrigins = [
  ...envOrigins,
  'http://localhost:5173',
  'http://127.0.0.1:5173',
];

app.use(
  cors({
    origin: (origin, callback) => {
      // Allow requests with no origin (e.g., mobile apps, curl, Postman)
      if (!origin) return callback(null, true);
      const normalizedOrigin = origin.replace(/\/+$/, '');
      if (allowedOrigins.includes(normalizedOrigin) || normalizedOrigin.endsWith('.vercel.app')) {
        return callback(null, true);
      }
      const corsError = new Error(`CORS policy blocked origin: ${origin}`);
      corsError.status = 403;
      return callback(corsError);
    },
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization'],
    credentials: true,
    optionsSuccessStatus: 204,
  })
);

app.use(express.json());

// Basic root / health check
app.get('/', (req, res) => {
  res.json({ status: 'ok', message: 'PrepCheck backend is running' });
});

// Routes
app.use('/api/auth', authRouter);
app.use('/api/subjects', subjectsRouter);
app.use('/api/upload', uploadRouter);
app.use('/api/ai', aiRouter);
app.use('/api/notes', notesRouter);

// Global JSON error handler so Express never leaks HTML error pages to fetch()
app.use((err, req, res, next) => {
  if (res.headersSent) {
    return next(err);
  }
  console.error('Server error:', err);
  const status = err.status || err.statusCode || 500;
  return res.status(status).json({ error: err.message || 'Internal server error.' });
});

// Start server and initialize database
const startServer = async () => {
  await initializeDB();
  app.listen(PORT, () => {
    console.log(`PrepCheck server is running on port ${PORT}`);
  });
};

startServer();
