import 'dotenv/config'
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

// Middleware
app.use(cors());
app.use(express.json());
app.use('/api/auth', authRouter);
app.use('/api/subjects', subjectsRouter);
app.use('/api/upload', uploadRouter);
app.use('/api/ai', aiRouter);
app.use('/api/notes', notesRouter);

  
// Start server and initialize SQLite database
const startServer = async () => {
  await initializeDB();
  app.listen(PORT, () => {
    console.log(`PrepCheck server is running at http://localhost:${PORT}`);
  });
};

startServer();