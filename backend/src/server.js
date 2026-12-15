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

// Allow requests from your Vercel frontend (and local dev if needed)
const allowedOrigins = [
  process.env.FRONTEND_URL,
  'http://localhost:5173',
].filter(Boolean);

app.use(
  cors({
    origin: (origin, callback) => {
      // Allow requests with no origin (e.g., mobile apps, curl, Postman)
      if (!origin) return callback(null, true);
      if (allowedOrigins.includes(origin) || origin.endsWith('.vercel.app')) {
        return callback(null, true);
      }
      return callback(new Error(`CORS policy blocked origin: ${origin}`));
    },
    credentials: true,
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

// Start server and initialize database
const startServer = async () => {
  await initializeDB();
  app.listen(PORT, () => {
    console.log(`PrepCheck server is running on port ${PORT}`);
  });
};

startServer();
