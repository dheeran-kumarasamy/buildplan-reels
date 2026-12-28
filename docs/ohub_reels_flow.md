# Ohub Reels — Pipeline Architecture (Buildohub & Planohub)

End-to-end automated vertical reel generator for **Buildohub** (construction material procurement & supply chain) and **Planohub** (project planning & workflow management).

## Services & Stack

| Service / Tool | Used For | Code |
|---|---|---|
| **Next.js 16 (App Router)** | UI workflow & API route handlers | `src/app/page.tsx`, `src/app/api/*` |
| **Gemini API** | Topic suggestions, English & multi-language scripts, script revisions, B-roll cut plan (`gemini-3.5-flash-lite` → `gemini-3.1-flash-lite` → `gemini-3.5-flash`, 15s per-model timeout) | `src/lib/gemini.ts` |
| **ElevenLabs V3** | Voice narration synthesis (supports emotion/break/emphasis cues) | `src/app/api/generate-audio/route.ts` |
| **Cloudinary** | Media hosting for generated audio (`ohub_reels_audio`) and final assembled MP4s (`ohub_reels_assembled`) | `generate-audio/route.ts`, `assemble-video/route.ts` |
| **HeyGen v3** | Product-aware AI avatar video generation (`avatar_iii`, `avatar_iv`, `avatar_v`, `heygen-avatar-6`) | `src/app/api/generate-avatar/route.ts` |
| **Veo 3.1 / Imagen 3** | Dynamic B-roll video & static image generation via Python (`google-genai`) | `src/lib/veo_generator.py`, `src/lib/imagen_generator.py` |
| **FFmpeg** | Duration measurement & final avatar + B-roll stitching (`ffmpeg-static` locally, `/usr/bin/ffmpeg` in Docker) | `generate-audio/route.ts`, `assemble-video/route.ts` |

## Editable Knowledge & Config Files

| File | Powers |
|---|---|
| `src/lib/workflowConfig.ts` | Product profiles (`buildohub`, `planohub`), narration languages (`en`, `ta`, `hi`, `en-ta`, `en-hi`), duration targets, word-count ranges, avatar engines |
| `src/lib/researchDoc.ts` | Algorithm rules, 7 reel templates, and 5 mixed combinations |
| `src/lib/masterPrompt.ts` | Hinglish ElevenLabs V3 style & formatting system prompt |
| `public/ohub_creative_director_prompt.md` | B-roll shot & visual style guide for Buildohub / Planohub |
| `public/avatars/{buildohub,planohub}/{casual,site,formal,studio}.png` | Product-aware avatar look preset thumbnails |
| `docs/ohub_content_buckets.csv` | Starter spreadsheet schema for content planning (not yet read at runtime) |

## 10-Step Workflow (8 UI Views)

1. **Product & Language** (`stage 1`) — Choose `buildohub` or `planohub`, plus narration language (`en`, `ta`, `hi`, `en-ta`, `en-hi`).
2. **Avatar Engine** (`stage 2`) — Choose HeyGen engine version (`3`, `4`, `5`, or `6`).
3. **Topic, Duration & Script Generation** (`steps 3–5`, `stage 3`) — Generate/pick topics via `GET /api/generate-topic`, set target duration (15–180s), then generate English draft via `POST /api/generate-english` and adapt to target language via `POST /api/generate-hinglish`.
4. **Edit & Approve Script** (`step 6`, `stage 4`) — Edit inline or revise via `POST /api/revise-script`.
5. **Voice Narration** (`step 7`, `stage 5`) — Generate voiceover & word timestamps via `POST /api/generate-audio`, upload to Cloudinary, and check actual vs target duration variance.
6. **B-Roll Settings** (`step 8`, `stage 6`) — Choose product-aware avatar look (`Casual`, `Site`, `Formal`, `Studio`), B-roll density (`Minimal`, `Standard`, `High`), and optional editor notes.
7. **B-Roll Plan** (`step 9`, `stage 7`) — Generate timestamp-synced B-roll JSON via `POST /api/generate-broll-plan` (strictly bounded before the avatar-only CTA zone).
8. **Avatar & Final Video Assembly** (`step 10`, `stage 8`) — Generate HeyGen avatar video via `POST /api/generate-avatar` (product+look avatar ID precedence), generate B-roll clips via Python scripts, stitch with FFmpeg, and upload final MP4 via `POST /api/assemble-video`.

## Environment Variables

See `.env.example` for the full list of required and optional variables (`GEMINI_API_KEY`, `GEMINI_MODEL`, `GEMINI_FALLBACK_MODEL`, `GEMINI_TIMEOUT_MS`, `ELEVENLABS_*`, `CLOUDINARY_*`, `HEYGEN_API_KEY`, `HEYGEN_AVATAR_ID`, and optional per-product/per-look `HEYGEN_AVATAR_ID_{BUILDOHUB,PLANOHUB}_{CASUAL,SITE,FORMAL,STUDIO}` overrides).

