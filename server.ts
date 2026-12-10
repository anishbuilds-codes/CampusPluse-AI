import 'dotenv/config';
import express, { type NextFunction, type Request, type Response } from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import fs from 'fs';
import { getApp, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import {
  COMPLAINT_CATEGORIES,
  type AiImageStatus,
  type AiSuggestedPriority,
  type AiTriageResult,
  type CampusInsightHighlight,
  type CampusInsightMetric,
  type CampusInsightResponse,
  type DuplicateDetectionResult,
  type DuplicateMatchSummary,
  type UserRole,
} from './src/types.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const BOOTSTRAP_ADMIN_EMAIL = (
  process.env.BOOTSTRAP_ADMIN_EMAIL || 'banerjeeanish015@gmail.com'
).toLowerCase();

interface FirebaseAppletConfig {
  projectId: string;
  firestoreDatabaseId?: string;
  storageBucket?: string;
}

const firebaseConfig = JSON.parse(
  fs.readFileSync(path.join(__dirname, 'firebase-applet-config.json'), 'utf8'),
) as FirebaseAppletConfig;

const adminApp = getApps().length
  ? getApp()
  : initializeApp({
      projectId: firebaseConfig.projectId,
    });
const adminAuth = getAuth(adminApp);

interface AuthenticatedCaller {
  uid: string;
  email: string;
  emailVerified: boolean;
  role: UserRole;
  idToken: string;
}

interface AuthedRequest extends Request {
  caller?: AuthenticatedCaller;
}

async function resolveTrustedRole(
  uid: string,
  email: string,
  emailVerified: boolean,
  idToken: string,
): Promise<UserRole> {
  if (!emailVerified) {
    return 'student';
  }

  if (email.toLowerCase() === BOOTSTRAP_ADMIN_EMAIL) {
    return 'admin';
  }

  const databaseId = firebaseConfig.firestoreDatabaseId || '(default)';
  const staffRoleUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    firebaseConfig.projectId,
  )}/databases/${encodeURIComponent(databaseId)}/documents/staffRoles/${encodeURIComponent(uid)}`;

  try {
    const resp = await fetch(staffRoleUrl, {
      headers: {
        Authorization: `Bearer ${idToken}`,
      },
    });
    if (resp.ok) {
      const docJson = (await resp.json()) as {
        fields?: { role?: { stringValue?: string } };
      };
      const assignedRole = docJson.fields?.role?.stringValue;
      if (assignedRole === 'admin' || assignedRole === 'management') {
        return assignedRole;
      }
    }
  } catch {
    // Default safely to least-privileged student role if staffRoles lookup is unavailable
  }

  return 'student';
}

async function requireFirebaseAuth(
  req: AuthedRequest,
  res: Response,
  next: NextFunction,
): Promise<void> {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Authentication required. Please sign in with Firebase.' });
    return;
  }

  const idToken = authHeader.slice('Bearer '.length).trim();
  if (!idToken) {
    res.status(401).json({ error: 'Missing Firebase ID token.' });
    return;
  }

  try {
    const decoded = await adminAuth.verifyIdToken(idToken);
    const email = decoded.email || '';
    const emailVerified = Boolean(decoded.email_verified);
    const role = await resolveTrustedRole(decoded.uid, email, emailVerified, idToken);

    req.caller = {
      uid: decoded.uid,
      email,
      emailVerified,
      role,
      idToken,
    };
    next();
  } catch {
    res.status(401).json({ error: 'Invalid or expired Firebase authentication token.' });
  }
}

function requireRoles(...allowedRoles: UserRole[]) {
  return (req: AuthedRequest, res: Response, next: NextFunction): void => {
    const caller = req.caller;
    if (!caller) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    if (!allowedRoles.includes(caller.role)) {
      res.status(403).json({
        error: `Access denied. Required role: ${allowedRoles.join(' or ')}. Current role: ${caller.role}.`,
      });
      return;
    }
    next();
  };
}

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    return null;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

const GEMINI_TIMEOUT_MS = 25_000;
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const ALLOWED_MIME_TYPES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
]);

class AiAnalysisValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AiAnalysisValidationError';
  }
}

class AiTimeoutError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AiTimeoutError';
  }
}

function clampString(value: string, maxLength: number): string {
  return value.trim().slice(0, maxLength);
}

function stripJsonFences(rawText: string): string {
  const trimmed = rawText.trim();
  if (trimmed.startsWith('```')) {
    return trimmed
      .replace(/^```(?:json)?\s*/i, '')
      .replace(/\s*```$/, '')
      .trim();
  }
  return trimmed;
}

function validateAndNormalizeAiAnalysis(
  rawText: string,
  hasPhoto: boolean,
): AiTriageResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(stripJsonFences(rawText));
  } catch {
    throw new AiAnalysisValidationError(
      'Gemini returned malformed JSON that could not be parsed.',
    );
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new AiAnalysisValidationError(
      'Gemini response did not match the expected JSON object structure.',
    );
  }

  const obj = parsed as Record<string, unknown>;

  if (typeof obj.category !== 'string') {
    throw new AiAnalysisValidationError('Gemini response is missing a valid category.');
  }
  const normalizedCategory = COMPLAINT_CATEGORIES.find(
    (c) => c.toLowerCase() === obj.category!.toString().trim().toLowerCase(),
  );
  if (!normalizedCategory) {
    throw new AiAnalysisValidationError(
      `Gemini returned an unsupported complaint category: "${String(obj.category)}".`,
    );
  }

  if (typeof obj.priority !== 'string') {
    throw new AiAnalysisValidationError('Gemini response is missing a valid priority.');
  }
  const priorityLower = obj.priority.trim().toLowerCase();
  const normalizedPriority: AiSuggestedPriority | null =
    priorityLower === 'low'
      ? 'Low'
      : priorityLower === 'medium'
        ? 'Medium'
        : priorityLower === 'high'
          ? 'High'
          : null;
  if (!normalizedPriority) {
    throw new AiAnalysisValidationError(
      `Gemini returned an invalid priority level: "${String(obj.priority)}". Expected Low, Medium, or High.`,
    );
  }

  if (typeof obj.locationHint !== 'string') {
    throw new AiAnalysisValidationError('Gemini response is missing a string locationHint.');
  }
  const locationHint = clampString(obj.locationHint, 160);

  if (typeof obj.summary !== 'string' || obj.summary.trim().length < 3) {
    throw new AiAnalysisValidationError('Gemini response is missing a valid issue summary.');
  }
  const summary = clampString(obj.summary, 500);

  if (typeof obj.explanation !== 'string' || obj.explanation.trim().length < 5) {
    throw new AiAnalysisValidationError(
      'Gemini response is missing a valid priority explanation.',
    );
  }
  const explanation = clampString(obj.explanation, 1000);

  if (typeof obj.confidence !== 'number' || !Number.isFinite(obj.confidence)) {
    throw new AiAnalysisValidationError('Gemini response is missing a numeric confidence score.');
  }
  if (obj.confidence < 0 || obj.confidence > 1) {
    throw new AiAnalysisValidationError(
      `Gemini confidence score (${obj.confidence}) is outside the expected 0.0–1.0 range.`,
    );
  }
  const confidence = Number(obj.confidence.toFixed(2));

  let imageStatus: AiImageStatus = 'not_provided';
  if (hasPhoto) {
    if (obj.imageStatus === 'clear' || obj.imageStatus === 'unclear') {
      imageStatus = obj.imageStatus;
    } else {
      throw new AiAnalysisValidationError('Gemini response returned an invalid imageStatus.');
    }
  }

  const needsClarification =
    typeof obj.needsClarification === 'boolean' ? obj.needsClarification : false;

  const clarificationQuestion =
    typeof obj.clarificationQuestion === 'string' && obj.clarificationQuestion.trim()
      ? clampString(obj.clarificationQuestion, 400)
      : undefined;

  const suggestedTitle =
    typeof obj.suggestedTitle === 'string' && obj.suggestedTitle.trim()
      ? clampString(obj.suggestedTitle, 140)
      : undefined;

  const requiresUrgentHumanReview =
    typeof obj.requiresUrgentHumanReview === 'boolean'
      ? obj.requiresUrgentHumanReview
      : false;

  const hazardNotice =
    typeof obj.hazardNotice === 'string' && obj.hazardNotice.trim()
      ? clampString(obj.hazardNotice, 400)
      : undefined;

  return {
    category: normalizedCategory,
    department: normalizedCategory,
    priority: normalizedPriority,
    locationHint,
    summary,
    explanation,
    confidence,
    imageStatus,
    needsClarification,
    clarificationQuestion,
    requiresUrgentHumanReview,
    hazardNotice,
    suggestedTitle,
  };
}

const IMMEDIATE_HAZARD_PATTERN =
  /\b(spark(?:s|ing)?|arc(?:ing)?|smoke|smoking|fire|flame|burning\s+smell|exposed\s+(?:live\s+)?wire|live\s+wire|electrocution|electric\s+shock|gas\s+leak|chemical\s+(?:spill|leak|fume)|toxic\s+fume|flooding|water\s+(?:near|on)\s+(?:outlet|panel|breaker|electrical)|blocked\s+(?:fire\s+)?exit|locked\s+(?:fire\s+|emergency\s+)?exit|ceiling\s+collapse|falling\s+(?:ceiling|debris|glass)|structural\s+collapse|biohazard|active\s+threat|weapon|assault)\b/i;

const DISMISSIVE_LANGUAGE_PATTERN =
  /\b(harmless|false\s+alarm|no\s+action\s+needed|ignore\s+this|auto[- ]?close|auto[- ]?reject)\b/i;

function applyConservativeSafetyHandling(
  analysis: AiTriageResult,
  input: { title: string; description: string; category: string },
): AiTriageResult {
  const combinedText = [
    input.title,
    input.description,
    input.category,
    analysis.summary,
    analysis.explanation,
    analysis.hazardNotice || '',
  ].join(' ');

  const hazardMatch = combinedText.match(IMMEDIATE_HAZARD_PATTERN);
  let requiresUrgentHumanReview = Boolean(analysis.requiresUrgentHumanReview || hazardMatch);
  let priority: AiSuggestedPriority = analysis.priority;
  let hazardNotice = analysis.hazardNotice;
  let explanation = analysis.explanation;

  if (DISMISSIVE_LANGUAGE_PATTERN.test(explanation)) {
    explanation =
      'Submitted complaint requires human staff review; AI never dismisses, closes, or rejects reports automatically. ' +
      explanation.replace(DISMISSIVE_LANGUAGE_PATTERN, 'requires review');
  }

  if (requiresUrgentHumanReview) {
    if (priority !== 'High') {
      priority = 'High';
      explanation = clampString(
        `Flagged conservatively for High priority & urgent human review due to potential safety hazard indicators. ${explanation}`,
        1000,
      );
    }
    if (!hazardNotice) {
      const matchedTerm = hazardMatch?.[0]
        ? `Potential immediate safety indicator ("${hazardMatch[0]}") reported`
        : 'Potential immediate safety indicator detected';
      hazardNotice = clampString(
        `${matchedTerm} — flagged for urgent human review. Advisory flag only; staff must verify on site.`,
        400,
      );
    }
  }

  return {
    ...analysis,
    priority,
    explanation,
    requiresUrgentHumanReview,
    hazardNotice,
  };
}

async function runWithTimeout<T>(
  operation: (signal: AbortSignal) => Promise<T>,
  timeoutMs: number,
): Promise<T> {
  const controller = new AbortController();
  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([
      operation(controller.signal),
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => {
          controller.abort();
          reject(new AiTimeoutError('Gemini AI analysis timed out. Please try again.'));
        }, timeoutMs);
      }),
    ]);
  } finally {
    if (timer) {
      clearTimeout(timer);
    }
  }
}

function mapGeminiError(err: unknown): { status: number; message: string } {
  if (err instanceof AiTimeoutError) {
    return { status: 504, message: err.message };
  }
  if (err instanceof AiAnalysisValidationError) {
    return { status: 502, message: err.message };
  }
  const rawMessage = err instanceof Error ? err.message : String(err);
  const lower = rawMessage.toLowerCase();

  if (lower.includes('abort') || lower.includes('timeout')) {
    return { status: 504, message: 'Gemini AI analysis timed out. Please try again.' };
  }
  if (lower.includes('429') || lower.includes('resource_exhausted') || lower.includes('quota')) {
    return {
      status: 429,
      message: 'Gemini AI rate limit or quota exceeded. Please try again shortly or verify billing in Settings > Secrets.',
    };
  }
  if (
    lower.includes('api_key_invalid') ||
    lower.includes('permission_denied') ||
    lower.includes('403')
  ) {
    return {
      status: 502,
      message: 'Gemini API key was rejected. Please verify GEMINI_API_KEY in Settings > Secrets.',
    };
  }
  if (lower.includes('not_found') || lower.includes('404')) {
    return {
      status: 502,
      message: 'Configured Gemini model was not found or is temporarily unavailable.',
    };
  }
  return {
    status: 502,
    message: 'Unable to complete Gemini AI analysis right now. Please try again.',
  };
}

interface FirestoreRestValue {
  stringValue?: string;
  timestampValue?: string;
  booleanValue?: boolean;
  integerValue?: string;
}

interface FirestoreRestDoc {
  name?: string;
  fields?: Record<string, FirestoreRestValue>;
}

interface DuplicateCandidate {
  complaintId: string;
  title: string;
  descriptionSnippet: string;
  category: string;
  location: string;
  building: string;
  status: string;
  createdAtIso: string;
  createdAtMs: number;
  heuristicScore: number;
}

const STOP_WORDS = new Set([
  'the', 'and', 'for', 'with', 'that', 'this', 'from', 'have', 'has', 'are', 'was',
  'were', 'not', 'but', 'near', 'into', 'onto', 'over', 'there', 'here', 'been',
  'being', 'about', 'issue', 'problem', 'complaint', 'report', 'campus', 'room',
  'floor', 'building', 'hall', 'block', 'please', 'needs', 'working', 'broken',
]);

function tokenizeMeaningful(text: string): Set<string> {
  const tokens = text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length >= 2 && !STOP_WORDS.has(t));
  return new Set(tokens);
}

function tokenizeLocation(text: string): Set<string> {
  const tokens = text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length >= 2 && t !== 'room' && t !== 'floor' && t !== 'block' && t !== 'building');
  return new Set(tokens);
}

function countIntersection(a: Set<string>, b: Set<string>): number {
  let count = 0;
  for (const item of a) {
    if (b.has(item)) count += 1;
  }
  return count;
}

async function runFirestoreStructuredQuery(
  idToken: string,
  structuredQuery: Record<string, unknown>,
): Promise<FirestoreRestDoc[]> {
  const databaseId = firebaseConfig.firestoreDatabaseId || '(default)';
  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    firebaseConfig.projectId,
  )}/databases/${encodeURIComponent(databaseId)}/documents:runQuery`;

  const resp = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${idToken}`,
    },
    body: JSON.stringify({ structuredQuery }),
  });

  if (!resp.ok) {
    return [];
  }

  const rows = (await resp.json()) as Array<{ document?: FirestoreRestDoc }>;
  if (!Array.isArray(rows)) return [];
  return rows.map((r) => r.document).filter((d): d is FirestoreRestDoc => Boolean(d?.fields));
}

function mapRestDocToCandidate(doc: FirestoreRestDoc): Omit<DuplicateCandidate, 'heuristicScore'> | null {
  const fields = doc.fields;
  if (!fields) return null;
  const docId = doc.name ? doc.name.split('/').pop() || '' : '';
  const complaintId = fields.complaintId?.stringValue || docId;
  if (!complaintId) return null;

  const title = fields.title?.stringValue || '';
  const descriptionSnippet =
    fields.descriptionSnippet?.stringValue || fields.description?.stringValue || '';
  const category = fields.category?.stringValue || '';
  const location = fields.location?.stringValue || '';
  const building = fields.building?.stringValue || location.split('·')[0]?.trim() || location;
  const status = fields.status?.stringValue || 'Submitted';
  const createdAtIso = fields.createdAt?.timestampValue || '';
  const parsedMs = createdAtIso ? Date.parse(createdAtIso) : NaN;
  const createdAtMs = Number.isFinite(parsedMs) ? parsedMs : 0;

  if (!title && !descriptionSnippet) return null;

  return {
    complaintId: clampString(complaintId, 32),
    title: clampString(title, 160),
    descriptionSnippet: clampString(descriptionSnippet, 500),
    category: clampString(category, 60),
    location: clampString(location, 160),
    building: clampString(building, 100),
    status: clampString(status, 40),
    createdAtIso: createdAtIso || new Date().toISOString(),
    createdAtMs,
  };
}

function prefilterAndScoreCandidates(
  rawDocs: FirestoreRestDoc[],
  input: {
    title: string;
    description: string;
    location: string;
    category: string;
    excludeComplaintId?: string;
  },
): DuplicateCandidate[] {
  const nowMs = Date.now();
  const fourteenDaysMs = 14 * 24 * 60 * 60 * 1000;
  const fortyEightHoursMs = 48 * 60 * 60 * 1000;
  const cutoffMs = nowMs - fourteenDaysMs;

  const deduped = new Map<string, Omit<DuplicateCandidate, 'heuristicScore'>>();
  for (const doc of rawDocs) {
    const mapped = mapRestDocToCandidate(doc);
    if (!mapped) continue;
    if (input.excludeComplaintId && mapped.complaintId === input.excludeComplaintId) {
      continue;
    }
    if (mapped.status === 'Rejected') {
      continue;
    }
    if (mapped.createdAtMs > 0 && mapped.createdAtMs < cutoffMs) {
      continue;
    }
    if (!deduped.has(mapped.complaintId)) {
      deduped.set(mapped.complaintId, mapped);
    }
  }

  const inputCatLower = input.category.trim().toLowerCase();
  const inputLocLower = input.location.trim().toLowerCase();
  const inputLocTokens = tokenizeLocation(input.location);
  const inputTextTokens = tokenizeMeaningful(`${input.title} ${input.description}`);

  const scored: DuplicateCandidate[] = [];

  for (const cand of deduped.values()) {
    let score = 0;
    const candCatLower = cand.category.toLowerCase();
    const sameCategory = Boolean(inputCatLower && candCatLower === inputCatLower);
    if (sameCategory) {
      score += 3;
    }

    const candLocLower = `${cand.location} ${cand.building}`.toLowerCase();
    const candLocTokens = tokenizeLocation(`${cand.location} ${cand.building}`);
    const locOverlap = countIntersection(inputLocTokens, candLocTokens);
    const exactLocSubstring =
      inputLocLower.length >= 4 &&
      (candLocLower.includes(inputLocLower) ||
        cand.location.toLowerCase().includes(inputLocLower));

    if (exactLocSubstring) {
      score += 5;
    } else if (locOverlap >= 2) {
      score += 4;
    } else if (locOverlap === 1) {
      score += 2;
    }

    const candTextTokens = tokenizeMeaningful(`${cand.title} ${cand.descriptionSnippet}`);
    const textOverlap = countIntersection(inputTextTokens, candTextTokens);
    if (textOverlap >= 3) {
      score += 4;
    } else if (textOverlap === 2) {
      score += 2.5;
    } else if (textOverlap === 1) {
      score += 1;
    }

    // Recency boost for reports filed within the last 48 hours
    if (cand.createdAtMs > 0 && nowMs - cand.createdAtMs <= fortyEightHoursMs) {
      score += 1;
    }

    // Require meaningful alignment (same category + some location/keyword overlap, OR strong location+keyword overlap across categories)
    const isPlausible =
      (sameCategory && (locOverlap >= 1 || textOverlap >= 1 || exactLocSubstring)) ||
      (locOverlap >= 2 && textOverlap >= 1) ||
      (exactLocSubstring && textOverlap >= 1);

    if (isPlausible && score >= 4) {
      scored.push({
        ...cand,
        heuristicScore: Number(score.toFixed(1)),
      });
    }
  }

  scored.sort((a, b) => {
    if (b.heuristicScore !== a.heuristicScore) {
      return b.heuristicScore - a.heuristicScore;
    }
    return b.createdAtMs - a.createdAtMs;
  });

  return scored.slice(0, 8);
}

function validateAndNormalizeDuplicateResult(
  rawText: string,
  candidates: DuplicateCandidate[],
): DuplicateDetectionResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(stripJsonFences(rawText));
  } catch {
    throw new AiAnalysisValidationError(
      'Gemini returned malformed JSON during duplicate assessment.',
    );
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new AiAnalysisValidationError(
      'Gemini duplicate response did not match expected JSON object structure.',
    );
  }

  const obj = parsed as Record<string, unknown>;
  const candidateMap = new Map(candidates.map((c) => [c.complaintId, c]));
  const rawMatches = Array.isArray(obj.matches) ? obj.matches : [];

  const seenIds = new Set<string>();
  const matches: DuplicateMatchSummary[] = [];

  for (const item of rawMatches) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const rec = item as Record<string, unknown>;
    const rawId = typeof rec.complaintId === 'string' ? rec.complaintId.trim() : '';
    const candidate = candidateMap.get(rawId);
    if (!candidate || seenIds.has(rawId)) continue;
    seenIds.add(rawId);

    const reason =
      typeof rec.reason === 'string' && rec.reason.trim()
        ? clampString(rec.reason, 240)
        : 'Reported in the same campus area with similar issue symptoms.';

    matches.push({
      complaintId: candidate.complaintId,
      title: candidate.title,
      location: candidate.location,
      category: candidate.category,
      status: candidate.status,
      createdAt: candidate.createdAtIso
        ? new Date(candidate.createdAtIso).toLocaleString('en-US', {
            month: 'short',
            day: 'numeric',
            hour: '2-digit',
            minute: '2-digit',
          })
        : 'Recent',
      reason,
    });

    if (matches.length >= 5) break;
  }

  // Also check top-level possibleDuplicateIds in case model placed IDs there
  if (matches.length === 0 && Array.isArray(obj.possibleDuplicateIds)) {
    for (const raw of obj.possibleDuplicateIds) {
      if (typeof raw !== 'string') continue;
      const candidate = candidateMap.get(raw.trim());
      if (!candidate || seenIds.has(candidate.complaintId)) continue;
      seenIds.add(candidate.complaintId);
      matches.push({
        complaintId: candidate.complaintId,
        title: candidate.title,
        location: candidate.location,
        category: candidate.category,
        status: candidate.status,
        createdAt: candidate.createdAtIso
          ? new Date(candidate.createdAtIso).toLocaleString('en-US', {
              month: 'short',
              day: 'numeric',
              hour: '2-digit',
              minute: '2-digit',
            })
          : 'Recent',
        reason: 'Semantically similar recent complaint in the same category/location.',
      });
      if (matches.length >= 5) break;
    }
  }

  const possibleDuplicateIds = matches.map((m) => m.complaintId);
  let explanation =
    typeof obj.explanation === 'string' && obj.explanation.trim()
      ? clampString(obj.explanation, 600)
      : possibleDuplicateIds.length > 0
        ? `Found ${possibleDuplicateIds.length} potentially related recent complaint(s) for administrator verification.`
        : 'Checked recent complaints in this category and location; none appear to describe the same incident.';

  if (/\b(auto[- ]?(?:merge|delete|reject)|automatically\s+(?:merged|deleted|rejected))\b/i.test(explanation)) {
    explanation =
      'Flagged as a possible duplicate for independent administrator verification; original reports remain preserved.';
  }

  return {
    possibleDuplicateIds,
    explanation,
    matches,
    checkedCandidateCount: candidates.length,
  };
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '10mb' }));

  let cachedStorageCheck: {
    checkedAt: number;
    available: boolean;
    reason?: string;
  } | null = null;

  app.get('/api/health', (_req, res) => {
    res.json({
      status: 'ok',
      service: 'CampusPulse AI',
      geminiConfigured: Boolean(getGeminiClient()),
    });
  });

  app.get('/api/storage/status', async (_req, res) => {
    const now = Date.now();
    if (cachedStorageCheck && now - cachedStorageCheck.checkedAt < 60_000) {
      res.json({
        available: cachedStorageCheck.available,
        reason: cachedStorageCheck.reason,
      });
      return;
    }

    const bucket = firebaseConfig.storageBucket?.trim();
    if (!bucket) {
      cachedStorageCheck = {
        checkedAt: now,
        available: false,
        reason:
          'Firebase Storage is not configured in this project. Photo uploads are disabled; complaints save directly to Cloud Firestore.',
      };
      res.json({ available: false, reason: cachedStorageCheck.reason });
      return;
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 2500);
    try {
      const probeUrl = `https://firebasestorage.googleapis.com/v0/b/${encodeURIComponent(
        bucket,
      )}/o?maxResults=1`;
      const probeResp = await fetch(probeUrl, { signal: controller.signal });
      if (probeResp.status === 404) {
        cachedStorageCheck = {
          checkedAt: now,
          available: false,
          reason:
            'Firebase Storage is unavailable in this Starter Tier project. Photo uploads are disabled; submit complaints using title, description, category, and location.',
        };
      } else {
        // 200, 401, or 403 indicates the Cloud Storage bucket exists.
        cachedStorageCheck = {
          checkedAt: now,
          available: true,
        };
      }
    } catch {
      cachedStorageCheck = {
        checkedAt: now,
        available: false,
        reason:
          'Firebase Storage is currently unreachable. Photo uploads are disabled; complaints save directly to Cloud Firestore.',
      };
    } finally {
      clearTimeout(timer);
    }

    res.json({
      available: cachedStorageCheck.available,
      reason: cachedStorageCheck.reason,
    });
  });

  // Server-verified session & trusted role resolution (never trusts browser-supplied role)
  app.get('/api/auth/session', requireFirebaseAuth, (req: AuthedRequest, res) => {
    const caller = req.caller!;
    res.json({
      authenticated: true,
      uid: caller.uid,
      email: caller.email,
      emailVerified: caller.emailVerified,
      role: caller.role,
    });
  });

  // Protected server-side dashboard authorization gate
  app.get('/api/dashboard/:portal', requireFirebaseAuth, (req: AuthedRequest, res) => {
    const caller = req.caller!;
    const portal = req.params.portal;

    if (
      portal !== 'student' &&
      portal !== 'history' &&
      portal !== 'admin' &&
      portal !== 'management'
    ) {
      res.status(404).json({ error: 'Unknown dashboard portal.' });
      return;
    }

    const portalAllowlist: Record<'student' | 'history' | 'admin' | 'management', UserRole[]> = {
      student: ['student', 'admin'],
      history: ['student', 'admin'],
      admin: ['admin'],
      management: ['management', 'admin'],
    };

    if (!portalAllowlist[portal].includes(caller.role)) {
      res.status(403).json({
        error: `Access restricted: "${portal}" dashboard requires ${portalAllowlist[portal].join(
          ' or ',
        )} privileges.`,
        role: caller.role,
      });
      return;
    }

    res.json({
      authorized: true,
      portal,
      uid: caller.uid,
      role: caller.role,
    });
  });

  // Trusted Server-Side Role Assignment Endpoint (never allows browser self-escalation)
  app.post(
    '/api/admin/assign-role',
    requireFirebaseAuth,
    requireRoles('admin'),
    async (req: AuthedRequest, res) => {
      const caller = req.caller!;
      if (!caller.emailVerified) {
        res.status(403).json({
          error: 'A verified administrator email is required to modify user roles.',
        });
        return;
      }

      const body = (req.body || {}) as {
        targetUid?: unknown;
        role?: unknown;
        department?: unknown;
      };

      const targetUid =
        typeof body.targetUid === 'string' ? body.targetUid.trim().slice(0, 128) : '';
      if (!targetUid || !/^[a-zA-Z0-9_-]+$/.test(targetUid)) {
        res.status(400).json({ error: 'Valid targetUid is required.' });
        return;
      }

      const nextRole = body.role;
      if (nextRole !== 'student' && nextRole !== 'admin' && nextRole !== 'management') {
        res.status(400).json({
          error: 'Role must be strictly one of: student, admin, management.',
        });
        return;
      }

      const cleanDepartment =
        typeof body.department === 'string' && body.department.trim().length > 0
          ? clampString(body.department, 100)
          : undefined;

      const databaseId = firebaseConfig.firestoreDatabaseId || '(default)';
      const docPrefix = `projects/${firebaseConfig.projectId}/databases/${databaseId}/documents`;
      const targetUserUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
        firebaseConfig.projectId,
      )}/databases/${encodeURIComponent(databaseId)}/documents/users/${encodeURIComponent(targetUid)}`;

      try {
        const userResp = await fetch(targetUserUrl, {
          headers: { Authorization: `Bearer ${caller.idToken}` },
        });

        if (userResp.status === 404) {
          res.status(404).json({ error: 'Target user profile does not exist in Firestore.' });
          return;
        }
        if (!userResp.ok) {
          res.status(userResp.status === 403 ? 403 : 502).json({
            error: `Unable to verify target user profile (HTTP ${userResp.status}).`,
          });
          return;
        }

        const userDoc = (await userResp.json()) as FirestoreRestDoc;
        const targetEmail = (userDoc.fields?.email?.stringValue || '').toLowerCase();
        if (targetEmail === BOOTSTRAP_ADMIN_EMAIL && nextRole !== 'admin') {
          res.status(403).json({
            error: 'The permanent project owner account cannot be demoted from admin.',
          });
          return;
        }

        const staffRoleWrite =
          nextRole === 'admin' || nextRole === 'management'
            ? {
                update: {
                  name: `${docPrefix}/staffRoles/${targetUid}`,
                  fields: {
                    uid: { stringValue: targetUid },
                    role: { stringValue: nextRole },
                    assignedBy: { stringValue: caller.uid },
                  },
                },
                updateTransforms: [
                  { fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' },
                ],
              }
            : {
                delete: `${docPrefix}/staffRoles/${targetUid}`,
              };

        const userUpdateFields: Record<string, FirestoreRestValue> = {
          role: { stringValue: nextRole },
        };
        const userMaskPaths = ['role'];
        if (cleanDepartment) {
          userUpdateFields.department = { stringValue: cleanDepartment };
          userMaskPaths.push('department');
        }

        const notifId = `notif-${Date.now().toString(36)}-${Math.random()
          .toString(36)
          .slice(2, 7)}`;

        const commitUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
          firebaseConfig.projectId,
        )}/databases/${encodeURIComponent(databaseId)}/documents:commit`;

        const commitResp = await fetch(commitUrl, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${caller.idToken}`,
          },
          body: JSON.stringify({
            writes: [
              staffRoleWrite,
              {
                update: {
                  name: `${docPrefix}/users/${targetUid}`,
                  fields: userUpdateFields,
                },
                updateMask: { fieldPaths: userMaskPaths },
              },
              {
                update: {
                  name: `${docPrefix}/notifications/${notifId}`,
                  fields: {
                    notificationId: { stringValue: notifId },
                    userId: { stringValue: targetUid },
                    message: {
                      stringValue: clampString(
                        `Your CampusPulse AI account role was updated to "${nextRole}" by an administrator.`,
                        500,
                      ),
                    },
                    read: { booleanValue: false },
                  },
                },
                currentDocument: { exists: false },
                updateTransforms: [
                  { fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' },
                ],
              },
            ],
          }),
        });

        if (!commitResp.ok) {
          const errDetail = await commitResp.text().catch(() => '');
          res.status(commitResp.status === 403 ? 403 : 502).json({
            error:
              commitResp.status === 403
                ? 'Firestore security rules denied the role assignment.'
                : `Failed to persist role update on server (${commitResp.status}): ${errDetail.slice(0, 160)}`,
          });
          return;
        }

        res.json({
          success: true,
          targetUid,
          role: nextRole,
          department: cleanDepartment,
          assignedBy: caller.uid,
        });
      } catch (err) {
        res.status(502).json({
          error:
            err instanceof Error
              ? err.message
              : 'Server error while assigning user role.',
        });
      }
    },
  );

  // Protected Gemini Multimodal Complaint Understanding Endpoint (authenticated users only)
  const handleAnalyzeComplaint = async (req: AuthedRequest, res: Response): Promise<void> => {
    const body = (req.body || {}) as {
      title?: unknown;
      description?: unknown;
      location?: unknown;
      category?: unknown;
      photoBase64?: unknown;
      photoMimeType?: unknown;
    };

    if (typeof body.description !== 'string' || body.description.trim().length < 5) {
      res.status(400).json({
        error: 'Complaint description (at least 5 characters) is required for AI analysis.',
      });
      return;
    }

    const cleanDescription = clampString(body.description, 2000);
    const cleanTitle = typeof body.title === 'string' ? clampString(body.title, 160) : '';
    const cleanLocation =
      typeof body.location === 'string' ? clampString(body.location, 160) : '';
    const cleanCategory =
      typeof body.category === 'string' ? clampString(body.category, 60) : '';

    let imagePart: { inlineData: { mimeType: string; data: string } } | null = null;

    if (body.photoBase64 !== undefined && body.photoBase64 !== null && body.photoBase64 !== '') {
      if (typeof body.photoBase64 !== 'string') {
        res.status(400).json({ error: 'Invalid photo payload format.' });
        return;
      }

      const rawMime =
        typeof body.photoMimeType === 'string' ? body.photoMimeType.trim().toLowerCase() : '';
      if (!ALLOWED_MIME_TYPES.has(rawMime)) {
        res.status(400).json({
          error: 'Unsupported image MIME type. Only JPG, JPEG, PNG, and WEBP are allowed.',
        });
        return;
      }
      const normalizedMime = rawMime === 'image/jpg' ? 'image/jpeg' : rawMime;

      const cleanBase64 = body.photoBase64.includes(',')
        ? body.photoBase64.split(',')[1]?.trim() || ''
        : body.photoBase64.trim();

      if (!cleanBase64 || !/^[A-Za-z0-9+/=]+$/.test(cleanBase64)) {
        res.status(400).json({ error: 'Uploaded image data is malformed.' });
        return;
      }

      const byteLength = Buffer.from(cleanBase64, 'base64').byteLength;
      if (byteLength <= 0 || byteLength > MAX_IMAGE_BYTES) {
        res.status(400).json({
          error: 'Uploaded photograph must be non-empty and under 5 MB.',
        });
        return;
      }

      imagePart = {
        inlineData: {
          mimeType: normalizedMime,
          data: cleanBase64,
        },
      };
    }

    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({
        error:
          'Gemini API key is not configured in environment secrets. Please set GEMINI_API_KEY in Settings > Secrets.',
      });
      return;
    }

    const systemInstruction = `You are CampusPulse AI, a conservative campus safety and operations priority classification assistant.
Your task is to analyze a student's complaint description, available photograph, and category together, and return a structured JSON classification.

CONSERVATIVE SAFETY & TRIAGE RULES:
1. Analyze ALL available inputs together: complaint description, uploaded photograph (if attached), and reported/selected category.
2. Assign strictly ONE suggested priority: "Low", "Medium", or "High". Explain clearly why this priority was suggested based on the description, image, and category.
3. Treat "priority" strictly as an advisory AI suggestion for administrator review—administrators may override it, and AI must NEVER close, reject, or dismiss any complaint automatically.
4. NEVER dismiss any complaint as harmless, a non-issue, or unworthy of attention, even if the description is brief or Low priority.
5. Potential immediate hazards MUST be flagged for urgent human review: set "requiresUrgentHumanReview" to true, suggest "High" priority, and summarize the visible/reported indicator in "hazardNotice" (e.g., sparks, smoke, burning smell, exposed wiring, gas/chemical fumes, water near electrical panels, blocked exits, falling debris, security threats).
6. NEVER claim or imply that a photograph proves a hidden electrical fault, internal wiring failure, or concealed structural defect. Only describe surface observations or explicitly stated details.
7. If a photograph is attached but blurry, dark, obstructed, out-of-focus, or ambiguous, set "imageStatus" to "unclear", explicitly state in "summary" or "explanation" that the image is unclear, and lower "confidence". If no image is attached, set "imageStatus" to "not_provided".
8. If there is insufficient information, set "needsClarification" to true, ask a concise question in "clarificationQuestion", mention missing info in "explanation", and reduce "confidence".
9. NEVER invent room numbers, building names, equipment models, or causes not visible in the image or stated in the text. If no location is stated or visible, set "locationHint" to "".
10. Select "category" strictly from: Electrical, Plumbing, Classroom Maintenance, Laboratory Equipment, Internet and Wi-Fi, Cleanliness, Security, Other.
11. Priority classification rubric:
    - High: potential immediate safety/security hazard, urgent human review trigger, active leak spreading, power/lighting outage in an active classroom/lab, or severe instruction disruption.
    - Medium: standard equipment malfunction, broken fan/projector, loose fixture, Wi-Fi disruption, or repair requiring scheduled inspection.
    - Low: minor wear, routine custodial request, or non-urgent cosmetic issue (still logged for staff action, never dismissed as harmless).
12. Return "confidence" as a decimal between 0.0 and 1.0 (for example, 0.91).`;

    const promptText = `Analyze this campus complaint using its description, ${
      imagePart ? 'attached photograph, ' : ''
    }and category:

Title: ${cleanTitle || '(Not provided)'}
Description: ${cleanDescription}
Category Context: ${cleanCategory || '(Not yet selected — infer best matching category)'}
Reporter Location Field: ${cleanLocation || '(Not provided)'}
Image Attached: ${imagePart ? 'Yes — examine alongside text and category' : 'No image attached'}

Return valid JSON matching the schema.`;

    const parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [];
    if (imagePart) {
      parts.push(imagePart);
    }
    parts.push({ text: promptText });

    const invokeGemini = async (signal: AbortSignal): Promise<AiTriageResult> => {
      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: { parts },
        config: {
          abortSignal: signal,
          systemInstruction,
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              category: {
                type: Type.STRING,
                enum: [...COMPLAINT_CATEGORIES],
                description: 'Most likely campus complaint category.',
              },
              priority: {
                type: Type.STRING,
                enum: ['Low', 'Medium', 'High'],
                description: 'Advisory suggested priority level: Low, Medium, or High.',
              },
              locationHint: {
                type: Type.STRING,
                description:
                  'Location extracted from text or visible signage, or empty string if none is stated or visible.',
              },
              summary: {
                type: Type.STRING,
                description:
                  'Concise one-sentence factual summary of the reported issue based strictly on stated text and visible image details.',
              },
              explanation: {
                type: Type.STRING,
                description:
                  'Clear explanation for the suggested priority citing description, image, and category without dismissing the issue.',
              },
              confidence: {
                type: Type.NUMBER,
                description: 'Confidence score between 0.0 and 1.0 (e.g. 0.91).',
              },
              imageStatus: {
                type: Type.STRING,
                enum: ['clear', 'unclear', 'not_provided'],
                description: 'Clarity assessment of the attached photograph.',
              },
              needsClarification: {
                type: Type.BOOLEAN,
                description:
                  'True when insufficient details are present and follow-up clarification is needed.',
              },
              clarificationQuestion: {
                type: Type.STRING,
                description:
                  'Concise clarification request if needsClarification is true, otherwise empty string.',
              },
              requiresUrgentHumanReview: {
                type: Type.BOOLEAN,
                description:
                  'True if potential immediate safety, electrical, fire, chemical, structural, or security hazard indicators warrant urgent human review.',
              },
              hazardNotice: {
                type: Type.STRING,
                description:
                  'Brief factual note describing the potential hazard indicator if requiresUrgentHumanReview is true, else empty string.',
              },
              suggestedTitle: {
                type: Type.STRING,
                description: 'Short factual title summarizing the issue.',
              },
            },
            required: [
              'category',
              'priority',
              'locationHint',
              'summary',
              'explanation',
              'confidence',
              'imageStatus',
              'needsClarification',
              'requiresUrgentHumanReview',
            ],
          },
        },
      });

      const rawText = (response.text ?? '').trim();
      if (!rawText) {
        throw new AiAnalysisValidationError('Gemini returned an empty response.');
      }
      const normalized = validateAndNormalizeAiAnalysis(rawText, Boolean(imagePart));
      return applyConservativeSafetyHandling(normalized, {
        title: cleanTitle,
        description: cleanDescription,
        category: cleanCategory,
      });
    };

    try {
      let analysis: AiTriageResult;
      try {
        analysis = await runWithTimeout(invokeGemini, GEMINI_TIMEOUT_MS);
      } catch (firstErr) {
        const msg = firstErr instanceof Error ? firstErr.message.toLowerCase() : '';
        const isTransient =
          !(firstErr instanceof AiTimeoutError) &&
          !(firstErr instanceof AiAnalysisValidationError) &&
          (msg.includes('503') || msg.includes('500') || msg.includes('unavailable'));
        if (!isTransient) {
          throw firstErr;
        }
        await new Promise((r) => setTimeout(r, 700));
        analysis = await runWithTimeout(invokeGemini, GEMINI_TIMEOUT_MS);
      }

      res.json({
        analysis,
        triage: analysis,
      });
    } catch (err) {
      const mapped = mapGeminiError(err);
      res.status(mapped.status).json({ error: mapped.message });
    }
  };

  app.post(
    '/api/ai/analyze-complaint',
    requireFirebaseAuth,
    requireRoles('student', 'admin'),
    handleAnalyzeComplaint,
  );
  app.post(
    '/api/ai/triage',
    requireFirebaseAuth,
    requireRoles('student', 'admin'),
    handleAnalyzeComplaint,
  );

  // Protected AI-Assisted Duplicate Complaint Detection Endpoint (never merges, deletes, or rejects)
  app.post(
    '/api/ai/detect-duplicates',
    requireFirebaseAuth,
    requireRoles('student', 'admin'),
    async (req: AuthedRequest, res) => {
      const caller = req.caller!;
      const body = (req.body || {}) as {
        title?: unknown;
        description?: unknown;
        location?: unknown;
        category?: unknown;
        excludeComplaintId?: unknown;
      };

      if (typeof body.description !== 'string' || body.description.trim().length < 5) {
        res.status(400).json({
          error: 'Complaint description (at least 5 characters) is required for duplicate detection.',
        });
        return;
      }

      const cleanTitle = typeof body.title === 'string' ? clampString(body.title, 160) : '';
      const cleanDescription = clampString(body.description, 2000);
      const cleanLocation =
        typeof body.location === 'string' ? clampString(body.location, 160) : '';
      const cleanCategory =
        typeof body.category === 'string' ? clampString(body.category, 60) : '';
      const excludeComplaintId =
        typeof body.excludeComplaintId === 'string'
          ? clampString(body.excludeComplaintId, 32)
          : undefined;

      try {
        // Optimized bounded queries enforcing Firestore security rules via caller's ID token
        const indexQueryAll: Record<string, unknown> = {
          from: [{ collectionId: 'complaintIndex' }],
          where: {
            fieldFilter: {
              field: { fieldPath: 'isPublicIndex' },
              op: 'EQUAL',
              value: { booleanValue: true },
            },
          },
          limit: 80,
        };

        const indexQueryCategory: Record<string, unknown> | null = cleanCategory
          ? {
              from: [{ collectionId: 'complaintIndex' }],
              where: {
                compositeFilter: {
                  op: 'AND',
                  filters: [
                    {
                      fieldFilter: {
                        field: { fieldPath: 'isPublicIndex' },
                        op: 'EQUAL',
                        value: { booleanValue: true },
                      },
                    },
                    {
                      fieldFilter: {
                        field: { fieldPath: 'category' },
                        op: 'EQUAL',
                        value: { stringValue: cleanCategory },
                      },
                    },
                  ],
                },
              },
              limit: 25,
            }
          : null;

        const complaintsSupplementalQuery: Record<string, unknown> =
          caller.role === 'admin'
            ? {
                from: [{ collectionId: 'complaints' }],
                orderBy: [{ field: { fieldPath: 'createdAt' }, direction: 'DESCENDING' }],
                limit: 30,
              }
            : {
                from: [{ collectionId: 'complaints' }],
                where: {
                  fieldFilter: {
                    field: { fieldPath: 'studentId' },
                    op: 'EQUAL',
                    value: { stringValue: caller.uid },
                  },
                },
                limit: 20,
              };

        const [indexAllDocs, indexCatDocs, complaintDocs] = await Promise.all([
          runFirestoreStructuredQuery(caller.idToken, indexQueryAll),
          indexQueryCategory
            ? runFirestoreStructuredQuery(caller.idToken, indexQueryCategory)
            : Promise.resolve([]),
          runFirestoreStructuredQuery(caller.idToken, complaintsSupplementalQuery),
        ]);

        const candidates = prefilterAndScoreCandidates(
          [...indexCatDocs, ...indexAllDocs, ...complaintDocs],
          {
            title: cleanTitle,
            description: cleanDescription,
            location: cleanLocation,
            category: cleanCategory,
            excludeComplaintId,
          },
        );

        // Skip Gemini AI call entirely when no plausible recent candidates pass deterministic filtering
        if (candidates.length === 0) {
          const emptyResult: DuplicateDetectionResult = {
            possibleDuplicateIds: [],
            explanation:
              'No recent complaints in this category or campus area appear related.',
            matches: [],
            checkedCandidateCount: 0,
          };
          res.json(emptyResult);
          return;
        }

        const ai = getGeminiClient();
        if (!ai) {
          res.status(503).json({
            error:
              'Gemini API key is not configured in environment secrets. Please set GEMINI_API_KEY in Settings > Secrets.',
          });
          return;
        }

        const candidateBlock = candidates
          .map(
            (c) =>
              `- ID: ${c.complaintId} | Category: ${c.category} | Location: ${c.location} | Status: ${c.status} | Reported: ${c.createdAtIso}\n  Title: ${c.title}\n  Summary: ${c.descriptionSnippet}`,
          )
          .join('\n');

        const dupSystemInstruction = `You are CampusPulse AI Duplicate Assessment Assistant.
Compare a newly submitted campus complaint against pre-filtered recent existing complaints to identify whether any existing report likely describes the SAME physical incident or recurring localized problem.

RULES:
1. Only include complaint IDs from the provided CANDIDATES list that genuinely appear semantically related (same facility/room/equipment/incident, even if worded differently).
2. Different rooms, different buildings, or unrelated equipment symptoms are NOT duplicates—do not force a match if none are truly related.
3. Return ONLY valid matching complaint IDs verbatim from CANDIDATES. Never invent IDs.
4. Keep "explanation" concise (1-2 sentences) explaining why the flagged reports appear related or why none match.
5. NEVER suggest deleting, merging, closing, or rejecting any report. All student submissions remain preserved for independent administrator verification.`;

        const dupPrompt = `NEW COMPLAINT:
Title: ${cleanTitle || '(Untitled)'}
Category: ${cleanCategory || '(Unspecified)'}
Location: ${cleanLocation || '(Unspecified)'}
Description: ${cleanDescription}

RECENT PRE-FILTERED CANDIDATES (${candidates.length}):
${candidateBlock}

Assess semantic similarity and return JSON matching the schema.`;

        const invokeDuplicateGemini = async (
          signal: AbortSignal,
        ): Promise<DuplicateDetectionResult> => {
          const response = await ai.models.generateContent({
            model: 'gemini-4-hydrogen',
            contents: dupPrompt,
            config: {
              abortSignal: signal,
              systemInstruction: dupSystemInstruction,
              thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
              responseMimeType: 'application/json',
              responseSchema: {
                type: Type.OBJECT,
                properties: {
                  possibleDuplicateIds: {
                    type: Type.ARRAY,
                    items: { type: Type.STRING },
                    description:
                      'Array of candidate complaintIds that appear to describe the same or closely related incident.',
                  },
                  matches: {
                    type: Type.ARRAY,
                    items: {
                      type: Type.OBJECT,
                      properties: {
                        complaintId: { type: Type.STRING },
                        reason: {
                          type: Type.STRING,
                          description: 'Brief 1-sentence reason explaining the similarity.',
                        },
                      },
                      required: ['complaintId', 'reason'],
                    },
                  },
                  explanation: {
                    type: Type.STRING,
                    description:
                      'Brief overall summary of duplicate findings for administrators.',
                  },
                },
                required: ['possibleDuplicateIds', 'matches', 'explanation'],
              },
            },
          });

          const rawText = (response.text ?? '').trim();
          if (!rawText) {
            throw new AiAnalysisValidationError('Gemini returned an empty duplicate response.');
          }
          return validateAndNormalizeDuplicateResult(rawText, candidates);
        };

        const result = await runWithTimeout(invokeDuplicateGemini, GEMINI_TIMEOUT_MS);
        res.json(result);
      } catch (err) {
        const mapped = mapGeminiError(err);
        res.status(mapped.status).json({ error: mapped.message });
      }
    },
  );

  type InsightFocusArea =
    | 'category'
    | 'department_pending'
    | 'recurring_issues'
    | 'monthly_resolved'
    | 'location_attention'
    | 'overview';

  interface SanitizedInsightRecord {
    complaintId: string;
    title: string;
    category: string;
    department: string;
    location: string;
    building: string;
    status: string;
    priority: string;
    urgentReview: boolean;
    duplicatesCount: number;
    createdAtMs: number;
    updatedAtMs: number;
  }

  interface ServerCampusAggregates {
    totalComplaints: number;
    resolvedCount: number;
    pendingCount: number;
    rejectedCount: number;
    resolutionRate: number;
    resolvedThisMonth: number;
    submittedThisMonth: number;
    periodLabel: string;
    avgResolutionHours: number;
    highOrCriticalCount: number;
    urgentReviewCount: number;
    statusCounts: Record<string, number>;
    categoryStats: Array<{ name: string; total: number; pending: number; resolved: number }>;
    departmentStats: Array<{ name: string; total: number; pending: number; resolved: number }>;
    locationStats: Array<{
      name: string;
      total: number;
      pending: number;
      resolved: number;
      highPriority: number;
    }>;
    recurringIssues: Array<{
      name: string;
      location: string;
      category: string;
      total: number;
      pending: number;
      resolved: number;
    }>;
    monthlyTrends: Array<{ month: string; reported: number; resolved: number }>;
  }

  async function fetchAuthorizedComplaintsForInsights(
    idToken: string,
  ): Promise<SanitizedInsightRecord[]> {
    const databaseId = firebaseConfig.firestoreDatabaseId || '(default)';
    const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
      firebaseConfig.projectId,
    )}/databases/${encodeURIComponent(databaseId)}/documents:runQuery`;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 12_000);
    let resp: globalThis.Response;
    try {
      resp = await fetch(url, {
        method: 'POST',
        signal: controller.signal,
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          structuredQuery: {
            from: [{ collectionId: 'complaints' }],
            orderBy: [{ field: { fieldPath: 'createdAt' }, direction: 'DESCENDING' }],
            limit: 200,
          },
        }),
      });
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        throw new Error('FIRESTORE_QUERY_TIMEOUT');
      }
      throw new Error('FIRESTORE_QUERY_FAILED:network');
    } finally {
      clearTimeout(timer);
    }

    if (!resp.ok) {
      const errSnippet = await resp.text().catch(() => '');
      console.error('[AI Insights Firestore Query Error]', resp.status, errSnippet.slice(0, 200));
      if (resp.status === 403 || resp.status === 401) {
        throw new Error('FIRESTORE_ACCESS_DENIED');
      }
      throw new Error(`FIRESTORE_QUERY_FAILED:${resp.status}`);
    }

    const rows = (await resp.json()) as Array<{ document?: FirestoreRestDoc }>;
    if (!Array.isArray(rows)) return [];

    // Strip all student PII (never read studentId, reporterName, email, or imageUrl)
    const records: SanitizedInsightRecord[] = [];
    for (const row of rows) {
      const fields = row.document?.fields;
      if (!fields) continue;

      const docId = row.document?.name?.split('/').pop() || '';
      const complaintId = clampString(fields.complaintId?.stringValue || docId, 32);
      if (!complaintId) continue;

      const title = clampString(fields.title?.stringValue || 'Campus Issue', 160);
      const category = clampString(fields.category?.stringValue || 'Other', 60);
      const department = clampString(
        fields.assignedDepartment?.stringValue || category || 'Other',
        60,
      );
      const location = clampString(
        fields.location?.stringValue || 'Unspecified Campus Area',
        160,
      );
      const building = clampString(location.split('·')[0]?.trim() || location, 100);
      const rawStatus = fields.status?.stringValue || 'Submitted';
      const status = rawStatus === 'Pending Review' ? 'Under Review' : rawStatus;
      const priority =
        fields.confirmedPriority?.stringValue ||
        fields.suggestedPriority?.stringValue ||
        'Medium';
      const urgentReview = Boolean(fields.aiUrgentReview?.booleanValue);
      const dupParsed = Number(fields.duplicatesCount?.integerValue || '0');
      const duplicatesCount = Number.isFinite(dupParsed) ? Math.max(0, dupParsed) : 0;

      const createdAtMs = fields.createdAt?.timestampValue
        ? Date.parse(fields.createdAt.timestampValue)
        : NaN;
      const updatedAtMs = fields.updatedAt?.timestampValue
        ? Date.parse(fields.updatedAt.timestampValue)
        : NaN;

      records.push({
        complaintId,
        title,
        category,
        department,
        location,
        building,
        status,
        priority,
        urgentReview,
        duplicatesCount,
        createdAtMs: Number.isFinite(createdAtMs) ? createdAtMs : 0,
        updatedAtMs: Number.isFinite(updatedAtMs) ? updatedAtMs : 0,
      });
    }

    return records;
  }

  function computeServerCampusAggregates(
    records: SanitizedInsightRecord[],
  ): ServerCampusAggregates {
    const now = new Date();
    const currentYear = now.getFullYear();
    const currentMonth = now.getMonth();
    const periodLabel = now.toLocaleString('en-US', { month: 'long', year: 'numeric' });

    const totalComplaints = records.length;
    let resolvedCount = 0;
    let pendingCount = 0;
    let rejectedCount = 0;
    let resolvedThisMonth = 0;
    let submittedThisMonth = 0;
    let highOrCriticalCount = 0;
    let urgentReviewCount = 0;
    let totalResolutionHours = 0;
    let resolutionSamples = 0;

    const statusCounts: Record<string, number> = {
      Submitted: 0,
      'Under Review': 0,
      Assigned: 0,
      'In Progress': 0,
      Resolved: 0,
      Rejected: 0,
    };

    const monthBuckets: Array<{
      year: number;
      monthIdx: number;
      month: string;
      reported: number;
      resolved: number;
    }> = [];
    for (let offset = 5; offset >= 0; offset -= 1) {
      const d = new Date(currentYear, currentMonth - offset, 1);
      monthBuckets.push({
        year: d.getFullYear(),
        monthIdx: d.getMonth(),
        month: d.toLocaleString('en-US', { month: 'short', year: 'numeric' }),
        reported: 0,
        resolved: 0,
      });
    }

    const catMap = new Map<string, { total: number; pending: number; resolved: number }>();
    const deptMap = new Map<string, { total: number; pending: number; resolved: number }>();
    const locMap = new Map<
      string,
      { name: string; total: number; pending: number; resolved: number; highPriority: number }
    >();
    const issueMap = new Map<
      string,
      {
        name: string;
        location: string;
        category: string;
        total: number;
        pending: number;
        resolved: number;
      }
    >();

    for (const r of records) {
      statusCounts[r.status] = (statusCounts[r.status] || 0) + 1;
      const isResolved = r.status === 'Resolved';
      const isRejected = r.status === 'Rejected';
      const isPending = !isResolved && !isRejected;
      const isHigh = r.priority === 'High' || r.priority === 'Critical' || r.urgentReview;

      if (isResolved) resolvedCount += 1;
      else if (isRejected) rejectedCount += 1;
      else pendingCount += 1;

      if (isHigh) highOrCriticalCount += 1;
      if (r.urgentReview) urgentReviewCount += 1;

      if (r.createdAtMs > 0) {
        const cd = new Date(r.createdAtMs);
        if (cd.getFullYear() === currentYear && cd.getMonth() === currentMonth) {
          submittedThisMonth += 1;
        }
        const bucket = monthBuckets.find(
          (b) => b.year === cd.getFullYear() && b.monthIdx === cd.getMonth(),
        );
        if (bucket) bucket.reported += 1;
      }

      if (isResolved) {
        const resolvedTs = r.updatedAtMs > 0 ? r.updatedAtMs : r.createdAtMs;
        if (resolvedTs > 0) {
          const rd = new Date(resolvedTs);
          if (rd.getFullYear() === currentYear && rd.getMonth() === currentMonth) {
            resolvedThisMonth += 1;
          }
          const bucket = monthBuckets.find(
            (b) => b.year === rd.getFullYear() && b.monthIdx === rd.getMonth(),
          );
          if (bucket) bucket.resolved += 1;
        }
        if (r.createdAtMs > 0 && r.updatedAtMs >= r.createdAtMs) {
          totalResolutionHours += (r.updatedAtMs - r.createdAtMs) / (1000 * 60 * 60);
          resolutionSamples += 1;
        }
      }

      const catEntry = catMap.get(r.category) || { total: 0, pending: 0, resolved: 0 };
      catEntry.total += 1;
      if (isPending) catEntry.pending += 1;
      if (isResolved) catEntry.resolved += 1;
      catMap.set(r.category, catEntry);

      const deptEntry = deptMap.get(r.department) || { total: 0, pending: 0, resolved: 0 };
      deptEntry.total += 1;
      if (isPending) deptEntry.pending += 1;
      if (isResolved) deptEntry.resolved += 1;
      deptMap.set(r.department, deptEntry);

      const locKey = r.building.toLowerCase();
      const locEntry = locMap.get(locKey) || {
        name: r.building,
        total: 0,
        pending: 0,
        resolved: 0,
        highPriority: 0,
      };
      locEntry.total += 1;
      if (isPending) locEntry.pending += 1;
      if (isResolved) locEntry.resolved += 1;
      if (isHigh) locEntry.highPriority += 1;
      locMap.set(locKey, locEntry);

      const issueKey = `${r.title.toLowerCase()}|${r.category.toLowerCase()}`;
      const issueEntry = issueMap.get(issueKey) || {
        name: r.title,
        location: r.building,
        category: r.category,
        total: 0,
        pending: 0,
        resolved: 0,
      };
      issueEntry.total += 1;
      if (isPending) issueEntry.pending += 1;
      if (isResolved) issueEntry.resolved += 1;
      issueMap.set(issueKey, issueEntry);
    }

    const resolutionRate =
      totalComplaints > 0
        ? Number(((resolvedCount / totalComplaints) * 100).toFixed(1))
        : 0;
    const avgResolutionHours =
      resolutionSamples > 0
        ? Number((totalResolutionHours / resolutionSamples).toFixed(1))
        : 0;

    const categoryStats = Array.from(catMap.entries())
      .map(([name, counts]) => ({ name, ...counts }))
      .sort((a, b) => b.total - a.total || b.pending - a.pending);

    const departmentStats = Array.from(deptMap.entries())
      .map(([name, counts]) => ({ name, ...counts }))
      .sort((a, b) => b.pending - a.pending || b.total - a.total);

    const locationStats = Array.from(locMap.values()).sort(
      (a, b) => b.pending - a.pending || b.highPriority - a.highPriority || b.total - a.total,
    );

    const recurringIssues = Array.from(issueMap.values()).sort(
      (a, b) => b.total - a.total || b.pending - a.pending,
    );

    return {
      totalComplaints,
      resolvedCount,
      pendingCount,
      rejectedCount,
      resolutionRate,
      resolvedThisMonth,
      submittedThisMonth,
      periodLabel,
      avgResolutionHours,
      highOrCriticalCount,
      urgentReviewCount,
      statusCounts,
      categoryStats,
      departmentStats,
      locationStats,
      recurringIssues,
      monthlyTrends: monthBuckets.map(({ month, reported, resolved }) => ({
        month,
        reported,
        resolved,
      })),
    };
  }

  function inferFallbackFocusArea(question: string): InsightFocusArea {
    const q = question.toLowerCase();
    if (q.includes('categor')) return 'category';
    if (q.includes('department') || q.includes('pending') || q.includes('backlog')) {
      return 'department_pending';
    }
    if (q.includes('frequent') || q.includes('common') || q.includes('recurring')) {
      return 'recurring_issues';
    }
    if (q.includes('month') || q.includes('resolved')) return 'monthly_resolved';
    if (q.includes('location') || q.includes('building') || q.includes('room') || q.includes('where')) {
      return 'location_attention';
    }
    return 'overview';
  }

  function buildSupportingFacts(
    agg: ServerCampusAggregates,
    focusArea: InsightFocusArea,
  ): {
    supportingMetrics: CampusInsightMetric[];
    highlightsTitle: string;
    highlights: CampusInsightHighlight[];
  } {
    const topCategory = agg.categoryStats[0];
    const topPendingDept = agg.departmentStats[0];
    const topLocation = agg.locationStats[0];

    if (focusArea === 'category') {
      return {
        supportingMetrics: [
          {
            label: 'Top Category',
            value: topCategory ? topCategory.name : 'None',
            detail: topCategory ? `${topCategory.total} total reports` : '0 reports',
            tone: 'primary',
          },
          {
            label: 'Top Category Pending',
            value: String(topCategory?.pending ?? 0),
            detail: `${topCategory?.resolved ?? 0} resolved`,
            tone: 'warning',
          },
          {
            label: 'Categories Active',
            value: String(agg.categoryStats.length),
            detail: `Across ${agg.totalComplaints} complaints`,
            tone: 'neutral',
          },
        ],
        highlightsTitle: 'Complaints by Category (Verified Firestore Counts)',
        highlights: agg.categoryStats.slice(0, 5).map((c) => ({
          name: c.name,
          total: c.total,
          pending: c.pending,
          resolved: c.resolved,
        })),
      };
    }

    if (focusArea === 'department_pending') {
      return {
        supportingMetrics: [
          {
            label: 'Most Pending Dept',
            value: topPendingDept ? topPendingDept.name : 'None',
            detail: topPendingDept ? `${topPendingDept.pending} pending` : '0 pending',
            tone: 'warning',
          },
          {
            label: 'Campus-Wide Pending',
            value: String(agg.pendingCount),
            detail: `${agg.resolutionRate}% overall resolution rate`,
            tone: 'primary',
          },
          {
            label: 'High / Urgent Open',
            value: String(agg.highOrCriticalCount),
            detail: `${agg.urgentReviewCount} flagged for urgent review`,
            tone: agg.highOrCriticalCount > 0 ? 'danger' : 'neutral',
          },
        ],
        highlightsTitle: 'Pending Backlog by Department (Verified Firestore Counts)',
        highlights: agg.departmentStats.slice(0, 5).map((d) => ({
          name: d.name,
          total: d.total,
          pending: d.pending,
          resolved: d.resolved,
        })),
      };
    }

    if (focusArea === 'monthly_resolved') {
      return {
        supportingMetrics: [
          {
            label: `Resolved (${agg.periodLabel})`,
            value: String(agg.resolvedThisMonth),
            detail: `${agg.submittedThisMonth} submitted this month`,
            tone: 'success',
          },
          {
            label: 'All-Time Resolved',
            value: String(agg.resolvedCount),
            detail: `${agg.resolutionRate}% of ${agg.totalComplaints} total`,
            tone: 'primary',
          },
          {
            label: 'Avg. Resolution Time',
            value: `${agg.avgResolutionHours} hrs`,
            detail: 'Measured from created to resolved',
            tone: 'neutral',
          },
        ],
        highlightsTitle: 'Recent Monthly Trend (Reported vs. Resolved)',
        highlights: agg.monthlyTrends
          .filter((m) => m.reported > 0 || m.resolved > 0)
          .slice(-4)
          .map((m) => ({
            name: m.month,
            total: m.reported,
            pending: Math.max(0, m.reported - m.resolved),
            resolved: m.resolved,
          })),
      };
    }

    if (focusArea === 'location_attention') {
      return {
        supportingMetrics: [
          {
            label: 'Top Attention Location',
            value: topLocation ? topLocation.name : 'None',
            detail: topLocation
              ? `${topLocation.pending} pending · ${topLocation.highPriority} high priority`
              : '0 pending',
            tone: 'danger',
          },
          {
            label: 'Active Campus Locations',
            value: String(agg.locationStats.length),
            detail: `${agg.pendingCount} open complaints campus-wide`,
            tone: 'primary',
          },
          {
            label: 'Urgent Flags',
            value: String(agg.urgentReviewCount),
            detail: 'Require prompt staff inspection',
            tone: agg.urgentReviewCount > 0 ? 'warning' : 'neutral',
          },
        ],
        highlightsTitle: 'Campus Locations Needing Attention (Verified Counts)',
        highlights: agg.locationStats.slice(0, 5).map((l) => ({
          name: l.name,
          total: l.total,
          pending: l.pending,
          resolved: l.resolved,
          note: l.highPriority > 0 ? `${l.highPriority} high/urgent` : undefined,
        })),
      };
    }

    if (focusArea === 'recurring_issues') {
      return {
        supportingMetrics: [
          {
            label: 'Most Frequent Issue',
            value: agg.recurringIssues[0]?.name || 'None',
            detail: agg.recurringIssues[0]
              ? `${agg.recurringIssues[0].total} report(s) · ${agg.recurringIssues[0].location}`
              : '0 reports',
            tone: 'primary',
          },
          {
            label: 'Total Tracked Issues',
            value: String(agg.totalComplaints),
            detail: `${agg.pendingCount} pending · ${agg.resolvedCount} resolved`,
            tone: 'neutral',
          },
          {
            label: 'Top Category',
            value: topCategory ? `${topCategory.name} (${topCategory.total})` : 'None',
            detail: `${agg.categoryStats.length} active categories`,
            tone: 'warning',
          },
        ],
        highlightsTitle: 'Most Frequently Reported Campus Issues',
        highlights: agg.recurringIssues.slice(0, 5).map((item) => ({
          name: item.name,
          total: item.total,
          pending: item.pending,
          resolved: item.resolved,
          note: `${item.category} · ${item.location}`,
        })),
      };
    }

    return {
      supportingMetrics: [
        {
          label: 'Total Complaints',
          value: String(agg.totalComplaints),
          detail: `${agg.pendingCount} pending · ${agg.resolvedCount} resolved`,
          tone: 'primary',
        },
        {
          label: `Resolved (${agg.periodLabel})`,
          value: String(agg.resolvedThisMonth),
          detail: `${agg.resolutionRate}% overall resolution rate`,
          tone: 'success',
        },
        {
          label: 'Most Pending Dept',
          value: topPendingDept ? `${topPendingDept.name} (${topPendingDept.pending})` : 'None',
          detail: topCategory ? `Top category: ${topCategory.name}` : undefined,
          tone: 'warning',
        },
      ],
      highlightsTitle: 'Department & Category Snapshot',
      highlights: agg.departmentStats.slice(0, 5).map((d) => ({
        name: d.name,
        total: d.total,
        pending: d.pending,
        resolved: d.resolved,
      })),
    };
  }

  // Protected Gemini AI Campus Insights Endpoint (management & admin only)
  app.post(
    '/api/ai/insights',
    requireFirebaseAuth,
    requireRoles('management', 'admin'),
    async (req: AuthedRequest, res) => {
      const caller = req.caller!;
      if (!caller.emailVerified) {
        res.status(403).json({
          error: 'A verified email address is required to access Cloud Firestore analytics.',
        });
        return;
      }

      const body = (req.body || {}) as {
        question?: unknown;
        history?: unknown;
      };

      if (typeof body.question !== 'string' || body.question.trim().length < 2) {
        res.status(400).json({ error: 'Please enter a question about campus operations.' });
        return;
      }

      const cleanQuestion = clampString(body.question, 500);
      const rawHistory = Array.isArray(body.history) ? body.history : [];
      const sanitizedHistory = rawHistory
        .filter(
          (item): item is { role: 'user' | 'assistant'; text: string } =>
            typeof item === 'object' &&
            item !== null &&
            ((item as { role?: unknown }).role === 'user' ||
              (item as { role?: unknown }).role === 'assistant') &&
            typeof (item as { text?: unknown }).text === 'string' &&
            (item as { text: string }).text.trim().length > 0,
        )
        .slice(-6)
        .map((item) => ({
          role: item.role,
          text: clampString(item.text, 500),
        }));

      try {
        // 1. Retrieve ONLY authorized complaint records directly from Cloud Firestore using caller's verified token
        const authorizedRecords = await fetchAuthorizedComplaintsForInsights(caller.idToken);
        const agg = computeServerCampusAggregates(authorizedRecords);

        const datasetSummary = {
          totalComplaints: agg.totalComplaints,
          pendingCount: agg.pendingCount,
          resolvedCount: agg.resolvedCount,
          rejectedCount: agg.rejectedCount,
          resolvedThisMonth: agg.resolvedThisMonth,
          resolutionRate: agg.resolutionRate,
        };

        // 2. Gracefully handle empty datasets without inventing statistics or wasting AI calls
        if (agg.totalComplaints === 0) {
          const emptyResponse: CampusInsightResponse = {
            question: cleanQuestion,
            isEmpty: true,
            generatedAt: new Date().toISOString(),
            periodLabel: agg.periodLabel,
            aiInterpretation:
              'More complaint data is required before AI Campus Insights can generate an analysis. There are currently 0 complaint records stored in Cloud Firestore.',
            supportingMetrics: [
              { label: 'Total Complaints', value: '0', detail: 'No records in Firestore yet', tone: 'neutral' },
              { label: `Resolved (${agg.periodLabel})`, value: '0', detail: '0% resolution rate', tone: 'neutral' },
              { label: 'Pending Queue', value: '0', detail: 'No open complaints', tone: 'neutral' },
            ],
            highlightsTitle: 'Live Dataset Status',
            highlights: [],
            followUpSuggestions: [],
            datasetSummary,
          };
          res.json(emptyResponse);
          return;
        }

        const ai = getGeminiClient();
        if (!ai) {
          res.status(503).json({
            error:
              'Gemini API key is not configured in environment secrets. Please set GEMINI_API_KEY in Settings > Secrets.',
          });
          return;
        }

        // 3. Build strictly anonymized, PII-free verified aggregate snapshot for Gemini
        const sanitizedAggregatePayload = {
          periodLabel: agg.periodLabel,
          datasetSummary,
          submittedThisMonth: agg.submittedThisMonth,
          avgResolutionHours: agg.avgResolutionHours,
          highOrCriticalCount: agg.highOrCriticalCount,
          urgentReviewCount: agg.urgentReviewCount,
          statusCounts: agg.statusCounts,
          categoriesByTotal: agg.categoryStats.slice(0, 10),
          departmentsByPending: agg.departmentStats.slice(0, 10),
          locationsNeedingAttention: agg.locationStats.slice(0, 10),
          mostFrequentIssues: agg.recurringIssues.slice(0, 10),
          recentMonthlyTrends: agg.monthlyTrends,
        };

        const historyBlock =
          sanitizedHistory.length > 0
            ? `\nRECENT CONVERSATION HISTORY:\n${sanitizedHistory
                .map((h) => `${h.role === 'user' ? 'Management User' : 'Assistant'}: ${h.text}`)
                .join('\n')}\n`
            : '';

        const insightSystemInstruction = `You are CampusPulse AI Executive Analyst assisting university leadership.
You are given verified, server-computed, anonymized statistics calculated directly from Cloud Firestore complaint records.

STRICT ACCURACY & PRIVACY RULES:
1. NEVER invent, guess, extrapolate, or alter any count, percentage, department name, category name, location, or trend. Quote ONLY exact figures present in VERIFIED_FIRESTORE_AGGREGATES.
2. NEVER expose, guess, or mention any individual student's name, email, or UID. Only discuss campus-wide aggregates, departments, categories, and building/room locations.
3. Answer the user's question (and any follow-up context from conversation history) clearly and concisely in 2–4 crisp executive sentences inside "aiInterpretation".
4. Choose "focusArea" that best matches the question:
   - "category" for category counts or top categories
   - "department_pending" for department workloads or pending backlogs
   - "recurring_issues" for frequently reported / recurring issues
   - "monthly_resolved" for monthly resolution counts or SLA velocity
   - "location_attention" for buildings/rooms/locations needing attention
   - "overview" for general campus summaries
5. Provide 2–3 relevant, concise follow-up questions in "followUpSuggestions" grounded in what exists in the dataset.`;

        const insightPrompt = `VERIFIED_FIRESTORE_AGGREGATES:
${JSON.stringify(sanitizedAggregatePayload, null, 2)}
${historyBlock}
CURRENT MANAGEMENT QUESTION:
"${cleanQuestion}"

Return valid JSON matching the schema.`;

        const invokeInsightsGemini = async (signal: AbortSignal) => {
          const response = await ai.models.generateContent({
            model: 'gemini-4-hydrogen',
            contents: insightPrompt,
            config: {
              abortSignal: signal,
              systemInstruction: insightSystemInstruction,
              thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
              responseMimeType: 'application/json',
              responseSchema: {
                type: Type.OBJECT,
                properties: {
                  focusArea: {
                    type: Type.STRING,
                    enum: [
                      'category',
                      'department_pending',
                      'recurring_issues',
                      'monthly_resolved',
                      'location_attention',
                      'overview',
                    ],
                  },
                  aiInterpretation: {
                    type: Type.STRING,
                    description:
                      'Concise 2–4 sentence executive interpretation grounded strictly in VERIFIED_FIRESTORE_AGGREGATES.',
                  },
                  followUpSuggestions: {
                    type: Type.ARRAY,
                    items: { type: Type.STRING },
                    description: '2–3 short natural follow-up questions.',
                  },
                },
                required: ['focusArea', 'aiInterpretation', 'followUpSuggestions'],
              },
            },
          });

          const rawText = (response.text ?? '').trim();
          if (!rawText) {
            throw new AiAnalysisValidationError('Gemini returned an empty insights response.');
          }

          let parsed: unknown;
          try {
            parsed = JSON.parse(stripJsonFences(rawText));
          } catch {
            throw new AiAnalysisValidationError('Gemini returned malformed JSON for insights.');
          }
          if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
            throw new AiAnalysisValidationError('Gemini insights output did not match JSON object.');
          }
          const obj = parsed as Record<string, unknown>;
          const rawFocus = typeof obj.focusArea === 'string' ? obj.focusArea : '';
          const validFocusAreas: InsightFocusArea[] = [
            'category',
            'department_pending',
            'recurring_issues',
            'monthly_resolved',
            'location_attention',
            'overview',
          ];
          const focusArea: InsightFocusArea = validFocusAreas.includes(
            rawFocus as InsightFocusArea,
          )
            ? (rawFocus as InsightFocusArea)
            : inferFallbackFocusArea(cleanQuestion);

          if (typeof obj.aiInterpretation !== 'string' || obj.aiInterpretation.trim().length < 5) {
            throw new AiAnalysisValidationError('Gemini returned an incomplete insights interpretation.');
          }
          const aiInterpretation = clampString(obj.aiInterpretation, 1000);

          const followUpSuggestions = Array.isArray(obj.followUpSuggestions)
            ? obj.followUpSuggestions
                .filter((s): s is string => typeof s === 'string' && s.trim().length > 3)
                .map((s) => clampString(s, 120))
                .slice(0, 3)
            : [];

          return { focusArea, aiInterpretation, followUpSuggestions };
        };

        let aiResult: Awaited<ReturnType<typeof invokeInsightsGemini>>;
        try {
          aiResult = await runWithTimeout(invokeInsightsGemini, GEMINI_TIMEOUT_MS);
        } catch (firstErr) {
          const firstMsg = firstErr instanceof Error ? firstErr.message.toLowerCase() : '';
          const isTransient =
            !(firstErr instanceof AiTimeoutError) &&
            !(firstErr instanceof AiAnalysisValidationError) &&
            (firstMsg.includes('503') ||
              firstMsg.includes('500') ||
              firstMsg.includes('unavailable'));
          if (!isTransient) {
            throw firstErr;
          }
          await new Promise((r) => setTimeout(r, 700));
          aiResult = await runWithTimeout(invokeInsightsGemini, GEMINI_TIMEOUT_MS);
        }

        const facts = buildSupportingFacts(agg, aiResult.focusArea);

        const payload: CampusInsightResponse = {
          question: cleanQuestion,
          isEmpty: false,
          generatedAt: new Date().toISOString(),
          periodLabel: agg.periodLabel,
          aiInterpretation: aiResult.aiInterpretation,
          supportingMetrics: facts.supportingMetrics,
          highlightsTitle: facts.highlightsTitle,
          highlights: facts.highlights,
          followUpSuggestions:
            aiResult.followUpSuggestions.length > 0
              ? aiResult.followUpSuggestions
              : [
                  'Which locations need attention?',
                  'How many complaints were resolved this month?',
                ],
          datasetSummary,
        };

        res.json(payload);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        console.error('[AI Insights Error]', msg);
        if (msg === 'FIRESTORE_ACCESS_DENIED') {
          res.status(403).json({
            error:
              'Firestore denied read access. Only authorized Management or Administrator accounts with verified emails can query campus-wide insights.',
          });
          return;
        }
        if (msg === 'FIRESTORE_QUERY_TIMEOUT') {
          res.status(504).json({
            error: 'Cloud Firestore query timed out while retrieving complaint records. Please try again.',
          });
          return;
        }
        if (msg.startsWith('FIRESTORE_QUERY_FAILED:')) {
          res.status(502).json({
            error: 'Unable to retrieve complaint records from Cloud Firestore right now. Please try again.',
          });
          return;
        }
        const mapped = mapGeminiError(err);
        res.status(mapped.status).json({ error: mapped.message });
      }
    },
  );

  app.all('/api/*', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`CampusPulse AI server running on http://0.0.0.0:${PORT}`);
  });
}

startServer();
