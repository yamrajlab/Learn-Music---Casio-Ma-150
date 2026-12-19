import dotenv from 'dotenv';
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

function getAiClient() {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

function extractYouTubeId(input: string): string | null {
  const trimmed = String(input || '').trim();
  if (!trimmed) return null;
  try {
    const withProtocol = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
    const url = new URL(withProtocol);
    const host = url.hostname.toLowerCase().replace(/^www\./, '');
    if (host === 'youtu.be') {
      const id = url.pathname.replace(/^\//, '').split('/')[0];
      return /^[A-Za-z0-9_-]{11}$/.test(id) ? id : null;
    }
    if (host === 'youtube.com' || host === 'm.youtube.com' || host === 'music.youtube.com') {
      const v = url.searchParams.get('v');
      if (v && /^[A-Za-z0-9_-]{11}$/.test(v)) return v;
      const parts = url.pathname.split('/').filter(Boolean);
      const idx = parts.findIndex((p) => p === 'embed' || p === 'shorts' || p === 'live');
      if (idx !== -1 && parts[idx + 1] && /^[A-Za-z0-9_-]{11}$/.test(parts[idx + 1])) {
        return parts[idx + 1];
      }
    }
  } catch {
    return null;
  }
  return null;
}

const MA150_NOTE_NAMES = new Set([
  'C', 'C#', 'DB', 'D', 'D#', 'EB', 'E', 'F', 'F#', 'GB', 'G', 'G#', 'AB', 'A', 'A#', 'BB', 'B',
]);

async function fetchYouTubeOEmbed(videoId: string) {
  const canonicalUrl = `https://www.youtube.com/watch?v=${videoId}`;
  try {
    const resp = await fetch(
      `https://www.youtube.com/oembed?url=${encodeURIComponent(canonicalUrl)}&format=json`,
      { signal: AbortSignal.timeout(6000) }
    );
    if (!resp.ok) return null;
    const data = (await resp.json()) as {
      title?: string;
      author_name?: string;
      thumbnail_url?: string;
    };
    return {
      videoId,
      url: canonicalUrl,
      title: data.title || 'YouTube Song',
      author: data.author_name || 'YouTube',
      thumbnailUrl: data.thumbnail_url || `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
    };
  } catch {
    return {
      videoId,
      url: canonicalUrl,
      title: '',
      author: '',
      thumbnailUrl: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
    };
  }
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  app.post('/api/songs/youtube-meta', async (req, res) => {
    const url = typeof req.body?.url === 'string' ? req.body.url.trim() : '';
    const videoId = extractYouTubeId(url);
    if (!videoId) {
      res.status(400).json({ error: 'Please paste a valid YouTube link (youtube.com or youtu.be).' });
      return;
    }

    const meta = await fetchYouTubeOEmbed(videoId);
    if (!meta) {
      res.status(502).json({ error: 'Could not read video details from YouTube.' });
      return;
    }
    res.json(meta);
  });

  app.post('/api/songs/generate', async (req, res) => {
    const youtubeUrl = typeof req.body?.youtubeUrl === 'string' ? req.body.youtubeUrl.trim() : '';
    const queryTitle = typeof req.body?.title === 'string' ? req.body.title.trim() : '';
    const difficulty =
      req.body?.difficulty === 'Intermediate' || req.body?.difficulty === 'Easy'
        ? req.body.difficulty
        : 'Beginner';
    const whiteKeyMode = Boolean(req.body?.preferEasyKey);

    let videoId: string | null = null;
    let ytMeta: {
      videoId: string;
      url: string;
      title: string;
      author: string;
      thumbnailUrl: string;
    } | null = null;

    if (youtubeUrl) {
      videoId = extractYouTubeId(youtubeUrl);
      if (!videoId) {
        res.status(400).json({ error: 'That does not look like a valid YouTube URL.' });
        return;
      }
      ytMeta = await fetchYouTubeOEmbed(videoId);
    }

    const resolvedQuery = queryTitle || ytMeta?.title || '';
    if (!resolvedQuery) {
      res.status(400).json({
        error: 'Enter a song title or a YouTube link whose title can be loaded.',
      });
      return;
    }

    const ai = getAiClient();
    if (!ai) {
      res.status(503).json({
        error:
          'Song generation requires GEMINI_API_KEY in Settings > Secrets. Add your API key and try again.',
      });
      return;
    }

    try {
      // Step 1: Ground real song facts (key, tempo, iconic chord loop & main hook) via google_search
      const researchPrompt = `Find accurate musical info for the song "${resolvedQuery}"${
        ytMeta?.author ? ` (from YouTube channel: ${ytMeta.author})` : ''
      }. Identify:
1. Clean song title and original artist.
2. Original key signature and approximate BPM.
3. Main verse/chorus chord progression (4-8 chords).
4. The recognizable main vocal or piano hook melody note sequence (in simple letter names with octaves).
Be concise and factual.`;

      const research = await ai.interactions.create({
        model: 'gemini-helium',
        input: researchPrompt,
        tools: [{ type: 'google_search' }],
        generation_config: { thinking_level: 'low' },
        store: false,
      });

      const sources: Array<{ url: string; title?: string }> = [];
      const seenUrls = new Set<string>();
      for (const step of research.steps ?? []) {
        if (step.type === 'model_output') {
          for (const block of step.content ?? []) {
            if (block.type === 'text') {
              for (const ann of block.annotations ?? []) {
                if (ann.type === 'url_citation' && ann.url && !seenUrls.has(ann.url)) {
                  seenUrls.add(ann.url);
                  sources.push({ url: ann.url, title: ann.title });
                }
              }
            }
          }
        }
      }

      const researchNotes = research.output_text || `Song: ${resolvedQuery}`;

      // Step 2: Produce a clean structured Casio MA-150 playable JSON arrangement
      const arrangementSchema = {
        type: 'object',
        properties: {
          title: { type: 'string' },
          artist: { type: 'string' },
          bpm: { type: 'integer' },
          keySignature: { type: 'string' },
          timeSignatureTop: { type: 'integer' },
          timeSignatureBottom: { type: 'integer' },
          description: { type: 'string' },
          tips: { type: 'array', items: { type: 'string' } },
          chords: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                beat: { type: 'number' },
                label: { type: 'string' },
                duration: { type: 'number' },
              },
              required: ['beat', 'label', 'duration'],
            },
          },
          sections: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                id: { type: 'string' },
                label: { type: 'string' },
                startBeat: { type: 'number' },
                endBeat: { type: 'number' },
              },
              required: ['id', 'label', 'startBeat', 'endBeat'],
            },
          },
          notes: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                note: { type: 'string', description: 'Scientific pitch name like C4, F#4, Bb3, strictly between C2 and C6' },
                beat: { type: 'number' },
                duration: { type: 'number' },
                hand: { type: 'string', enum: ['right', 'left'] },
                finger: { type: 'integer' },
                lyric: { type: 'string' },
              },
              required: ['note', 'beat', 'duration', 'hand'],
            },
          },
        },
        required: ['title', 'artist', 'bpm', 'keySignature', 'description', 'tips', 'notes', 'chords'],
      };

      const arrangePrompt = `Create a playable, musically accurate piano keyboard arrangement for a beginner-to-intermediate learner on a 49-key Casio MA-150 (range strictly C2 to C6).

Song reference facts:
${researchNotes}

Target difficulty: ${difficulty}.
${whiteKeyMode ? 'IMPORTANT: Transpose cleanly into C Major or A Minor (mostly white keys) so it is super fast to learn!' : 'Keep original key if practical, otherwise simplify gently.'}

Arrangement rules:
- Produce 16 to 32 beats (4 to 8 bars) covering the most recognizable main hook/chorus so the player learns the best part immediately.
- Right hand ("right"): main recognizable melody in octave 4 or 5 (C4 to G5) with realistic finger numbers (1-5).
- Left hand ("left"): steady bass root notes (or simple fifths for Intermediate) in octave 2 or 3 (C2 to G3) aligned with the chord changes.
- Every single note MUST use standard sharp/flat names like C4, G3, F#4, Bb3 and stay strictly inside C2 to C6.
- Include 2-4 crisp, actionable fast-learning tips tailored to a 49-key Casio MA-150 keyboard.
- Include chord cues covering beats 0 through the end.
- Include 2 clear sections for A-B looping.`;

      const arranged = await ai.interactions.create({
        model: 'gemini-helium',
        input: arrangePrompt,
        system_instruction:
          'You are an expert piano teacher and arranger specializing in compact 49-key Casio MA-150 keyboards. Always output accurate, musically pleasing, easy-to-play note sequences.',
        generation_config: { thinking_level: 'low' },
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: arrangementSchema,
        },
        store: false,
      });

      const rawText = arranged.output_text?.trim();
      if (!rawText) {
        res.status(502).json({ error: 'Gemini returned an empty arrangement. Please retry.' });
        return;
      }

      const parsed = JSON.parse(rawText);
      const validNotes = Array.isArray(parsed.notes)
        ? parsed.notes.filter((n: { note?: string }) => {
            if (typeof n?.note !== 'string') return false;
            const match = /^([A-Ga-g][#b]?)(-?\d)$/.exec(n.note.trim());
            return Boolean(match && MA150_NOTE_NAMES.has(match[1].toUpperCase()));
          })
        : [];

      if (validNotes.length === 0) {
        res.status(502).json({
          error: 'Could not extract playable notes for that song. Try another title or link.',
        });
        return;
      }

      res.json({
        song: {
          id: `yt-${Date.now()}`,
          title: String(parsed.title || resolvedQuery).slice(0, 90),
          artist: String(parsed.artist || ytMeta?.author || 'Imported Song').slice(0, 80),
          difficulty,
          bpm: Math.max(50, Math.min(180, Number(parsed.bpm) || 96)),
          timeSignature: [
            Number(parsed.timeSignatureTop) === 3 ? 3 : 4,
            4,
          ],
          keySignature: String(parsed.keySignature || (whiteKeyMode ? 'C Major' : 'Standard')).slice(0, 40),
          description: String(parsed.description || 'Playable Casio MA-150 arrangement.').slice(0, 320),
          tips: Array.isArray(parsed.tips) ? parsed.tips.map(String).slice(0, 5) : [],
          chords: Array.isArray(parsed.chords) ? parsed.chords : [],
          sections: Array.isArray(parsed.sections) ? parsed.sections : [],
          notes: validNotes,
          youtubeId: videoId || undefined,
          youtubeUrl: ytMeta?.url || (youtubeUrl || undefined),
          thumbnailUrl: ytMeta?.thumbnailUrl || undefined,
          source: videoId ? 'youtube' : 'custom',
          createdAt: Date.now(),
          sources: sources.slice(0, 5),
        },
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Unexpected server error.';
      console.error('[song-generate]', err);
      res.status(500).json({ error: `Could not generate arrangement: ${msg}` });
    }
  });

  if (isProduction) {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Keycraft server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
