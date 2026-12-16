import express from 'express';
import { GoogleGenAI, Type } from '@google/genai';
import { verifyToken } from '../middleware/auth.js';
import { queryChromaNotes } from '../vectorDb.js';

const router = express.Router();
const ai = new GoogleGenAI({});

const MODELS = [
  'gemini-3.5-flash-lite',
  'gemini-3.5-flash',
  'gemini-2.5-flash-lite',
  'gemini-2.5-flash'
];

function extractReadableError(error) {
  const raw = String(error?.message || 'AI request failed.');
  try {
    const parsed = JSON.parse(raw);
    if (parsed?.error?.message) {
      return parsed.error.message;
    }
  } catch {
    // Not JSON; return raw message
  }
  return raw;
}

async function generateWithFallback(contents, responseSchema) {
  if (!process.env.GEMINI_API_KEY) {
    const err = new Error('GEMINI_API_KEY is not configured on the server.');
    err.status = 500;
    throw err;
  }

  let lastError;

  for (const model of MODELS) {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        return await ai.models.generateContent({
          model,
          contents,
          config: {
            responseMimeType: 'application/json',
            responseSchema
          }
        });
      } catch (err) {
        lastError = err;
        const status = err?.status || err?.code;
        const msg = String(err?.message || '');
        const isTransient =
          status === 503 ||
          status === 429 ||
          msg.includes('high demand') ||
          msg.includes('UNAVAILABLE') ||
          msg.includes('RESOURCE_EXHAUSTED');
        const isNotFound = status === 404 || msg.includes('NOT_FOUND');

        if (isNotFound) break; // Try next model immediately
        if (isTransient && attempt === 0) {
          await new Promise((r) => setTimeout(r, 1500));
          continue;
        }
        if (isTransient) break; // Try next model if still transient
        throw err;
      }
    }
  }

  throw lastError;
}

function parseJsonResponse(response) {
  if (!response?.text) {
    throw new Error('Empty response received from model.');
  }
  const cleaned = response.text
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/, '');
  return JSON.parse(cleaned);
}

function parseOptionalSubjectId(subjectId) {
  if (subjectId === undefined || subjectId === null || String(subjectId).trim() === '') {
    return { valid: true, value: undefined };
  }
  const parsed = Number(subjectId);
  if (!Number.isInteger(parsed) || parsed <= 0) {
    return { valid: false, value: undefined };
  }
  return { valid: true, value: parsed };
}

const quizSchema = {
  type: Type.OBJECT,
  properties: {
    questions: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          question: { type: Type.STRING },
          options: {
            type: Type.ARRAY,
            items: { type: Type.STRING }
          },
          correctIndex: { type: Type.INTEGER },
          explanation: { type: Type.STRING }
        },
        required: ['question', 'options', 'correctIndex', 'explanation']
      }
    }
  },
  required: ['questions']
};

const studyPlanSchema = {
  type: Type.OBJECT,
  properties: {
    summary: { type: Type.STRING },
    steps: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          stepNumber: { type: Type.INTEGER },
          title: { type: Type.STRING },
          focusPoints: {
            type: Type.ARRAY,
            items: { type: Type.STRING }
          },
          estimatedMinutes: { type: Type.INTEGER }
        },
        required: ['stepNumber', 'title', 'focusPoints', 'estimatedMinutes']
      }
    }
  },
  required: ['summary', 'steps']
};

// POST /api/ai/quiz
router.post('/quiz', verifyToken, async (req, res) => {
  try {
    const { topic, subject_id, questionCount = 5 } = req.body || {};

    if (!topic || typeof topic !== 'string' || topic.trim().length === 0) {
      return res.status(400).json({ error: 'topic is required.' });
    }

    const parsedSubject = parseOptionalSubjectId(subject_id);
    if (!parsedSubject.valid) {
      return res.status(400).json({ error: 'subject_id must be a valid numeric ID.' });
    }

    const safeCount = Math.min(Math.max(Number(questionCount) || 5, 1), 15);
    const matches = await queryChromaNotes(
      topic.trim(),
      { subjectId: parsedSubject.value, userId: req.user.userId },
      5
    );

    if (matches.length === 0) {
      return res.status(404).json({
        error: 'No matching study notes found for that topic/subject. Upload a PDF first or clear the Subject ID filter.'
      });
    }

    const contextBlock = matches
      .map((m, i) => `[Chunk ${i + 1} | Note ID: ${m.metadata.noteId ?? 'unknown'}]\n${m.text}`)
      .join('\n\n---\n\n');

    const prompt = `
Create ${safeCount} multiple-choice quiz questions (4 options each) on "${topic.trim()}" using ONLY the study note excerpts below.
Do not add facts outside the excerpts.

Study Note Excerpts:
${contextBlock}
`.trim();

    const response = await generateWithFallback(prompt, quizSchema);
    const parsed = parseJsonResponse(response);
    const rawQuestions = Array.isArray(parsed?.questions) ? parsed.questions : [];
    const questions = rawQuestions
      .filter((q) => q && typeof q.question === 'string' && Array.isArray(q.options) && q.options.length > 0)
      .map((q) => ({
        ...q,
        correctIndex:
          Number.isInteger(q.correctIndex) && q.correctIndex >= 0 && q.correctIndex < q.options.length
            ? q.correctIndex
            : 0,
        explanation: q.explanation || ''
      }));

    if (questions.length === 0) {
      throw new Error('Could not generate valid quiz questions from the study notes.');
    }

    return res.status(200).json({
      topic: topic.trim(),
      subjectId: parsedSubject.value ?? null,
      chunksUsed: matches.length,
      sourceNoteIds: [...new Set(matches.map((m) => m.metadata.noteId).filter(Boolean))],
      questions
    });
  } catch (error) {
    console.error('AI quiz route error:', error);
    return res.status(error.status || 500).json({ error: extractReadableError(error) });
  }
});

// POST /api/ai/study-plan
router.post('/study-plan', verifyToken, async (req, res) => {
  try {
    const { topic, subject_id, availableMinutes = 60 } = req.body || {};

    if (!topic || typeof topic !== 'string' || topic.trim().length === 0) {
      return res.status(400).json({ error: 'topic is required.' });
    }

    const parsedSubject = parseOptionalSubjectId(subject_id);
    if (!parsedSubject.valid) {
      return res.status(400).json({ error: 'subject_id must be a valid numeric ID.' });
    }

    const safeMinutes = Math.min(Math.max(Number(availableMinutes) || 60, 15), 300);
    const matches = await queryChromaNotes(
      topic.trim(),
      { subjectId: parsedSubject.value, userId: req.user.userId },
      6
    );

    if (matches.length === 0) {
      return res.status(404).json({
        error: 'No matching study notes found for that topic/subject. Upload a PDF first or clear the Subject ID filter.'
      });
    }

    const contextBlock = matches
      .map((m, i) => `[Chunk ${i + 1} | Note ID: ${m.metadata.noteId ?? 'unknown'}]\n${m.text}`)
      .join('\n\n---\n\n');

    const prompt = `
Build a focused ${safeMinutes}-minute step-by-step study plan for "${topic.trim()}" based ONLY on the study note excerpts below.

Study Note Excerpts:
${contextBlock}
`.trim();

    const response = await generateWithFallback(prompt, studyPlanSchema);
    const plan = parseJsonResponse(response);
    if (!plan || typeof plan !== 'object' || !Array.isArray(plan.steps)) {
      throw new Error('Could not generate a valid study plan from the study notes.');
    }

    return res.status(200).json({
      topic: topic.trim(),
      subjectId: parsedSubject.value ?? null,
      chunksUsed: matches.length,
      sourceNoteIds: [...new Set(matches.map((m) => m.metadata.noteId).filter(Boolean))],
      plan
    });
  } catch (error) {
    console.error('AI study-plan route error:', error);
    return res.status(error.status || 500).json({ error: extractReadableError(error) });
  }
});

export default router;
