import {
  COMPLAINT_CATEGORIES,
  type AiTriageResult,
  type CampusInsightResponse,
  type DuplicateDetectionResult,
} from '../types';

const AI_FETCH_TIMEOUT_MS = 45_000;

export class AiHttpError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = 'AiHttpError';
    this.status = status;
  }
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
    reader.onerror = () => reject(new Error('Could not read the selected photograph for AI analysis.'));
    reader.readAsDataURL(file);
  });
}

function isValidClientAnalysis(data: unknown): data is AiTriageResult {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return false;
  const obj = data as Record<string, unknown>;
  const validPriority =
    obj.priority === 'Low' || obj.priority === 'Medium' || obj.priority === 'High';
  const validCategory =
    typeof obj.category === 'string' &&
    COMPLAINT_CATEGORIES.includes(obj.category as (typeof COMPLAINT_CATEGORIES)[number]);
  const validConfidence =
    typeof obj.confidence === 'number' &&
    Number.isFinite(obj.confidence) &&
    obj.confidence >= 0 &&
    obj.confidence <= 1;

  return (
    validPriority &&
    validCategory &&
    validConfidence &&
    typeof obj.locationHint === 'string' &&
    typeof obj.summary === 'string' &&
    obj.summary.trim().length > 0 &&
    typeof obj.explanation === 'string' &&
    obj.explanation.trim().length > 0 &&
    typeof obj.requiresUrgentHumanReview === 'boolean'
  );
}

export async function analyzeComplaintWithGemini(
  idToken: string,
  input: {
    title?: string;
    description: string;
    location?: string;
    category?: string;
    imageFile?: File | null;
  },
): Promise<AiTriageResult> {
  let photoBase64: string | undefined;
  let photoMimeType: string | undefined;

  if (input.imageFile) {
    photoMimeType = input.imageFile.type || 'image/jpeg';
    photoBase64 = await readFileAsDataUrl(input.imageFile);
  }

  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), AI_FETCH_TIMEOUT_MS);

  try {
    const response = await fetch('/api/ai/analyze-complaint', {
      method: 'POST',
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify({
        title: input.title?.trim() || '',
        description: input.description.trim(),
        location: input.location?.trim() || '',
        category: input.category?.trim() || '',
        photoBase64,
        photoMimeType,
      }),
    });

    const payload = (await response.json().catch(() => ({}))) as {
      analysis?: unknown;
      triage?: unknown;
      error?: string;
    };

    if (!response.ok) {
      throw new Error(
        payload.error || `AI complaint analysis failed (HTTP ${response.status}).`,
      );
    }

    const candidate = payload.analysis ?? payload.triage;
    if (!isValidClientAnalysis(candidate)) {
      throw new Error('Server returned an unexpected AI analysis format.');
    }

    return candidate;
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw new Error('AI complaint analysis timed out. Please try again.');
    }
    throw err instanceof Error
      ? err
      : new Error('Unable to reach the Gemini AI analysis service.');
  } finally {
    window.clearTimeout(timer);
  }
}

function isValidDuplicateResult(data: unknown): data is DuplicateDetectionResult {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return false;
  const obj = data as Record<string, unknown>;
  return (
    Array.isArray(obj.possibleDuplicateIds) &&
    typeof obj.explanation === 'string' &&
    Array.isArray(obj.matches)
  );
}

export async function detectDuplicateComplaintsWithGemini(
  idToken: string,
  input: {
    title?: string;
    description: string;
    location?: string;
    category?: string;
    excludeComplaintId?: string;
  },
): Promise<DuplicateDetectionResult> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), AI_FETCH_TIMEOUT_MS);

  try {
    const response = await fetch('/api/ai/detect-duplicates', {
      method: 'POST',
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify({
        title: input.title?.trim() || '',
        description: input.description.trim(),
        location: input.location?.trim() || '',
        category: input.category?.trim() || '',
        excludeComplaintId: input.excludeComplaintId?.trim() || undefined,
      }),
    });

    const payload = (await response.json().catch(() => ({}))) as unknown;
    if (!response.ok) {
      const errObj = payload as { error?: string };
      throw new Error(
        errObj.error || `Duplicate complaint check failed (HTTP ${response.status}).`,
      );
    }

    if (!isValidDuplicateResult(payload)) {
      throw new Error('Server returned an unexpected duplicate detection format.');
    }

    return payload;
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw new Error('Duplicate complaint check timed out.');
    }
    throw err instanceof Error
      ? err
      : new Error('Unable to reach the AI duplicate detection service.');
  } finally {
    window.clearTimeout(timer);
  }
}

function isValidCampusInsightResponse(data: unknown): data is CampusInsightResponse {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return false;
  const obj = data as Record<string, unknown>;
  return (
    typeof obj.question === 'string' &&
    typeof obj.isEmpty === 'boolean' &&
    typeof obj.aiInterpretation === 'string' &&
    Array.isArray(obj.supportingMetrics) &&
    Array.isArray(obj.highlights) &&
    Array.isArray(obj.followUpSuggestions) &&
    typeof obj.datasetSummary === 'object' &&
    obj.datasetSummary !== null
  );
}

export async function askCampusInsightsWithGemini(
  idToken: string,
  input: {
    question: string;
    history?: Array<{ role: 'user' | 'assistant'; text: string }>;
  },
): Promise<CampusInsightResponse> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), AI_FETCH_TIMEOUT_MS);

  try {
    const response = await fetch('/api/ai/insights', {
      method: 'POST',
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify({
        question: input.question.trim(),
        history: (input.history || []).slice(-6),
      }),
    });

    const payload = (await response.json().catch(() => ({}))) as unknown;
    if (!response.ok) {
      const errObj = payload as { error?: string };
      throw new AiHttpError(
        errObj.error || `AI Campus Insights request failed (HTTP ${response.status}).`,
        response.status,
      );
    }

    if (!isValidCampusInsightResponse(payload)) {
      throw new Error('Server returned an unexpected Campus Insights format.');
    }

    return payload;
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw new Error('AI Campus Insights timed out. Please try again.');
    }
    throw err instanceof Error
      ? err
      : new Error('Unable to reach the AI Campus Insights service.');
  } finally {
    window.clearTimeout(timer);
  }
}
